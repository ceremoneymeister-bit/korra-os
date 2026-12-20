"""KORRA regression. Use the upstream app, DB and state workspace, stub the model and mount handshake."""

import asyncio
from uuid import uuid4
from unittest.mock import AsyncMock

import pytest
from sqlalchemy import select
from sqlalchemy.ext.asyncio import async_sessionmaker

from app.core.config import settings
from app.core.exceptions import AlreadyExistsError
from app.db.models.agent_run import AgentRun
from app.db.models.chat_file import ChatFile
from app.db.models.conversation import Conversation
from app.db.models.project_filesystem import ProjectFilesystemBinding
from app.db.models.sandbox_connection import SandboxConnection
from app.db.models.user import User
from app.repositories import conversation as conversation_repo
from app.services.agent_chat import ChatAgentRunner
from app.services.agent_runner import AgentRunnerService
from app.services.attachments import AttachmentRouter, workspace_path
from app.services.conversation import ConversationService
from app.services.workspace_turn_guard import admit
from tests.integration.test_earlier_attachments_screened import (
    _guarded_agent,
    _owner,
    _stored_files,
    model_calls as model_calls,
    storage as storage,
)

pytestmark = pytest.mark.anyio


@pytest.mark.parametrize("surface", ["web", "api"])
@pytest.mark.parametrize("outcome", ["cancelled", "failed", "completed"])
async def test_binding_during_pdf(
    db, engine, storage, model_calls, monkeypatch, surface, outcome
):
    import pymupdf

    ctx = await _owner(db)
    agent = await _guarded_agent(db, ctx)
    chat = Conversation(organization_id=ctx.organization_id, user_id=ctx.user_id)
    conn = SandboxConnection(
        organization_id=ctx.organization_id, name="local", kind="docker"
    )
    db.add_all([chat, conn])
    await db.flush()
    user = await db.get(User, ctx.user_id)
    text = "Read the attachment"
    prompt = await conversation_repo.create_message(
        db, conversation_id=chat.id, role="user", content=text
    )
    with pymupdf.open() as doc:
        for i in range(3):
            doc.new_page().insert_text((70, 70), f"Fixture {i}")
        data = doc.tobytes()
    pdf = ChatFile(
        id=uuid4(),
        user_id=ctx.user_id,
        filename="Планировка.pdf",
        mime_type="application/pdf",
        size=len(data),
        storage_path=await storage.save(str(ctx.user_id), "fixture.pdf", data),
        file_type="pdf",
        parsed_content="Fixture 0",
        read_status="ready",
        read_by="builtin",
    )
    db.add(pdf)
    await db.flush()
    if surface == "web":
        await ConversationService(db).link_files_to_message(
            prompt.id, [str(pdf.id)], user_id=ctx.user_id
        )
    await db.commit()
    scope = dict(organization_id=ctx.organization_id, conversation_id=chat.id)
    observer = async_sessionmaker(engine, expire_on_commit=False)
    original = AgentRunnerService.prepare
    binding_id = uuid4()
    prepared = []

    async def prepare(self, *args, **kwargs):
        p = await original(self, *args, **kwargs)
        if not prepared:
            db.add(
                ProjectFilesystemBinding(
                    **scope,
                    id=binding_id,
                    connection_id=conn.id,
                    workspace_id=p.workspace.row_id,
                    session_name=str(chat.id),
                    token_digest="synthetic",
                    ciphertext="synthetic",
                    secret_key_version=1,
                )
            )
            await db.flush()
        p.workspace.filesystem_binding_id = binding_id
        prepared.append(p)
        return p

    monkeypatch.setattr(AgentRunnerService, "prepare", prepare)
    monkeypatch.setattr(settings, "RUN_HEARTBEAT_SECONDS", 0.1)
    started, release = asyncio.Event(), asyncio.Event()
    route = AttachmentRouter.build_prompt

    async def opening(self, *args):
        started.set()
        await release.wait()
        if outcome == "failed":
            raise RuntimeError("synthetic attachment failure")
        return await route(self, *args)

    monkeypatch.setattr(AttachmentRouter, "build_prompt", opening)

    async def stream(run):
        async for _ in run:
            pass

    async def send():
        if surface == "web":
            return await ChatAgentRunner(db).run(
                user=user,
                agent_id=agent.id,
                user_input=text,
                **scope,
                prompt_message_id=prompt.id,
                message_history=[],
                ask_user=AsyncMock(return_value=[]),
                stream=stream,
                attachments=[pdf],
            )
        return await AgentRunnerService(db).execute(
            ctx, agent.id, text, conversation_id=chat.id, attachments=[pdf]
        )

    task = asyncio.create_task(send())
    wait = asyncio.create_task(started.wait())
    try:
        await asyncio.wait(
            [task, wait], timeout=15, return_when=asyncio.FIRST_COMPLETED
        )
        if task.done():
            await task
        assert started.is_set()
        run_id = prepared[0].run.id
        async with observer() as session:
            assert await session.get(ProjectFilesystemBinding, binding_id) is not None
            with pytest.raises(AlreadyExistsError, match="active writer"):
                await admit(session, **scope)
            for _ in range(40):
                if await session.scalar(
                    select(AgentRun.heartbeat_at).where(AgentRun.id == run_id)
                ):
                    break
                await asyncio.sleep(0.05)
            else:
                pytest.fail("missing preparation heartbeat")
        if outcome == "cancelled":
            task.cancel()
            with pytest.raises(asyncio.CancelledError):
                await task
        elif outcome == "failed":
            release.set()
            with pytest.raises(RuntimeError, match="synthetic attachment failure"):
                await task
        else:
            release.set()
            await task
    finally:
        wait.cancel()
        if not task.done():
            task.cancel()
        await asyncio.gather(task, wait, return_exceptions=True)
    async with observer() as session:
        row = await session.get(AgentRun, run_id)
        assert row.status == outcome and row.ended_at is not None
        await admit(session, **scope)
    if outcome != "completed":
        assert not model_calls
        if surface == "api":
            return
        _, retry = await AgentRunnerService(db).execute(
            ctx, agent.id, "Retry from previous upload", conversation_id=chat.id
        )
        assert retry.status == "completed"
    assert len(model_calls) == 1
    assert workspace_path(pdf) in await _stored_files(db, chat.id)
