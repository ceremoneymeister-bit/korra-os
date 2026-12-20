"""Image generation over ChatGPT / Codex OAuth subscriptions and CLIProxyAPI gateways.

Supports every subscription topology used in KORRA OS without requiring a separate
pay-as-you-go OpenAI or Google API key in Vault:
  1. Organization CLIProxyAPI gateway (`provider == "cliproxyapi"` or compatible proxy).
  2. Personal `subscription_accounts` gateway (`app.subscription_gateway` per-member scope,
     with or without an `account-<24hex>/` pinned account prefix).
  3. Direct Vault `openai_codex` OAuth credentials (`https://chatgpt.com/backend-api/codex/responses`
     SSE `image_generation` tool call, omitting `tool_choice`).
  4. Fallback lookup of the runner's personal gateway scope or organization CLIProxyAPI /
     Codex model profile when the agent's primary chat model runs on another vendor.
"""

from __future__ import annotations

import base64
import json
import logging
import re
from typing import Any

import httpx
from pydantic_ai.usage import RequestUsage

from app.agents.capabilities.budget import assert_ambient_budget, record_ambient_usage

logger = logging.getLogger(__name__)

CODEX_SUBSCRIPTION_PREFIX = "codex-subscription"
CODEX_MODEL_SPEC_RESOURCE = "codex_model_spec"

_CODEX_RESPONSES_BASE_URL = "https://chatgpt.com/backend-api/codex"
_CODEX_HOST_MODELS = ("gpt-6.2-sol", "gpt-6.1-sol", "gpt-5.6-luna", "gpt-5.5", "gpt-5.4")
_CODEX_INSTRUCTIONS = (
    "You are an assistant that must fulfill image generation requests "
    "by using the image_generation tool when provided."
)
_ACCOUNT_PREFIX_RE = re.compile(r"^(account-[a-f0-9]{24})/")
_VALID_SIZES = frozenset({"1024x1024", "1536x1024", "1024x1536"})
_ASPECT_SIZES = {
    "16:9": "1536x1024",
    "3:2": "1536x1024",
    "4:3": "1536x1024",
    "21:9": "1536x1024",
    "9:16": "1024x1536",
    "2:3": "1024x1536",
    "3:4": "1024x1536",
    "1:1": "1024x1024",
}
_EXT_MIME = {
    "png": ("png", "image/png"),
    "jpeg": ("jpg", "image/jpeg"),
    "jpg": ("jpg", "image/jpeg"),
    "webp": ("webp", "image/webp"),
}


class CodexSubscriptionUnavailable(RuntimeError):
    """Raised when no usable ChatGPT / Codex subscription credential is attached."""


class CodexImageGenerationError(RuntimeError):
    """Raised when the subscription upstream rejects or fails the image request."""


def normalize_codex_image_options(tool_settings: dict[str, Any]) -> dict[str, str]:
    """Map capability tool_settings to Codex-accepted image parameters."""
    raw_size = str(tool_settings.get("size") or "").strip()
    aspect = str(tool_settings.get("aspect_ratio") or "").strip()
    if raw_size in _VALID_SIZES:
        size = raw_size
    elif aspect in _ASPECT_SIZES:
        size = _ASPECT_SIZES[aspect]
    else:
        size = "1024x1024"

    raw_quality = str(tool_settings.get("quality") or "").strip().lower()
    quality = raw_quality if raw_quality in {"low", "medium", "high"} else "medium"

    raw_bg = str(tool_settings.get("background") or "").strip().lower()
    background = raw_bg if raw_bg in {"transparent", "opaque", "auto"} else "opaque"

    raw_fmt = str(tool_settings.get("output_format") or "").strip().lower()
    output_format = raw_fmt if raw_fmt in {"png", "jpeg", "webp"} else "png"
    if background == "transparent" and output_format == "jpeg":
        output_format = "png"

    return {
        "size": size,
        "quality": quality,
        "background": background,
        "output_format": output_format,
    }


def _jwt_account_id(access_token: str) -> str | None:
    try:
        parts = access_token.split(".")
        if len(parts) < 2:
            return None
        padded = parts[1] + "=" * (-len(parts[1]) % 4)
        claims = json.loads(base64.urlsafe_b64decode(padded))
        acct = claims.get("https://api.openai.com/auth", {}).get("chatgpt_account_id")
        return acct if isinstance(acct, str) and acct else None
    except Exception:
        return None


def _usage_from_payload(payload: Any) -> RequestUsage:
    usage = payload.get("usage") if isinstance(payload, dict) else None
    if not isinstance(usage, dict):
        return RequestUsage(input_tokens=0, output_tokens=0)
    inp = usage.get("input_tokens") or usage.get("prompt_tokens") or 0
    out = usage.get("output_tokens") or usage.get("completion_tokens") or 0
    return RequestUsage(
        input_tokens=int(inp) if isinstance(inp, (int, float)) else 0,
        output_tokens=int(out) if isinstance(out, (int, float)) else 0,
    )


async def _generate_via_gateway(
    *,
    base_url: str,
    api_key: str,
    image_model: str,
    chat_model: str | None,
    prompt: str,
    options: dict[str, str],
) -> tuple[bytes, RequestUsage]:
    """Call CLIProxyAPI / subscription-gateway `/v1/images/generations`."""
    candidates: list[str] = []
    if chat_model:
        m = _ACCOUNT_PREFIX_RE.match(chat_model)
        if m:
            candidates.append(f"{m.group(1)}/{image_model}")
    if image_model not in candidates:
        candidates.append(image_model)

    url = f"{base_url.rstrip('/')}/images/generations"
    headers = {
        "Authorization": f"Bearer {api_key}",
        "Content-Type": "application/json",
    }
    last_error = "gateway returned no image"
    async with httpx.AsyncClient(timeout=httpx.Timeout(240.0, connect=15.0)) as client:
        for candidate in candidates:
            body = {
                "model": candidate,
                "prompt": prompt,
                "size": options["size"],
                "quality": options["quality"],
                "background": options["background"],
                "output_format": options["output_format"],
            }
            resp = await client.post(url, headers=headers, json=body)
            if resp.status_code != 200:
                last_error = f"HTTP {resp.status_code}: {resp.text[:240]}"
                if resp.status_code in {400, 404, 503} and len(candidates) > 1:
                    continue
                raise CodexImageGenerationError(last_error)

            payload = resp.json()
            rows = payload.get("data") if isinstance(payload, dict) else None
            first = rows[0] if isinstance(rows, list) and rows and isinstance(rows[0], dict) else None
            b64 = first.get("b64_json") if isinstance(first, dict) else None
            if isinstance(b64, str) and b64:
                return base64.b64decode(b64), _usage_from_payload(payload)
            last_error = "gateway response contained no b64_json image payload"

    raise CodexImageGenerationError(last_error)


async def _generate_via_codex_responses(
    *,
    access_token: str,
    account_id: str | None,
    image_model: str,
    host_model: str | None,
    prompt: str,
    options: dict[str, str],
) -> tuple[bytes, RequestUsage]:
    """Call `https://chatgpt.com/backend-api/codex/responses` directly over SSE."""
    headers: dict[str, str] = {
        "Accept": "text/event-stream",
        "Authorization": f"Bearer {access_token}",
        "Content-Type": "application/json",
        "User-Agent": "codex_cli_rs/0.0.0 (KorraOS)",
        "originator": "codex_cli_rs",
    }
    resolved_acct = account_id or _jwt_account_id(access_token)
    if resolved_acct:
        headers["ChatGPT-Account-ID"] = resolved_acct

    models_to_try: list[str] = []
    if host_model and "/" not in host_model and not host_model.startswith("gpt-image"):
        models_to_try.append(host_model)
    for m in _CODEX_HOST_MODELS:
        if m not in models_to_try:
            models_to_try.append(m)

    url = f"{_CODEX_RESPONSES_BASE_URL}/responses"
    last_error = "Codex stream contained no completed image_generation_call"
    async with httpx.AsyncClient(timeout=httpx.Timeout(300.0, connect=20.0)) as client:
        for caller_model in models_to_try:
            payload = {
                "model": caller_model,
                "store": False,
                "instructions": _CODEX_INSTRUCTIONS,
                "input": [
                    {
                        "type": "message",
                        "role": "user",
                        "content": [{"type": "input_text", "text": prompt}],
                    }
                ],
                "tools": [
                    {
                        "type": "image_generation",
                        "model": image_model,
                        "size": options["size"],
                        "quality": options["quality"],
                        "output_format": options["output_format"],
                        "background": options["background"],
                        "action": "auto",
                        "partial_images": 0,
                    }
                ],
                # Never send tool_choice: Codex backend rejects hosted tool_choice.
                "stream": True,
            }
            async with client.stream("POST", url, headers=headers, json=payload) as resp:
                if resp.status_code != 200:
                    raw_err = (await resp.aread()).decode("utf-8", "replace")[:260]
                    last_error = f"HTTP {resp.status_code}: {raw_err}"
                    if resp.status_code in {400, 404} and "model" in raw_err.lower():
                        continue
                    raise CodexImageGenerationError(last_error)

                result_b64: str | None = None
                usage = RequestUsage(input_tokens=0, output_tokens=0)
                async for line in resp.aiter_lines():
                    if not line.startswith("data:"):
                        continue
                    raw = line[5:].strip()
                    if not raw or raw == "[DONE]":
                        continue
                    try:
                        event = json.loads(raw)
                    except ValueError:
                        continue
                    if not isinstance(event, dict):
                        continue
                    etype = event.get("type")
                    if etype == "response.output_item.done":
                        item = event.get("item")
                        if (
                            isinstance(item, dict)
                            and item.get("type") == "image_generation_call"
                            and isinstance(item.get("result"), str)
                            and item["result"]
                        ):
                            result_b64 = item["result"]
                    elif etype == "response.completed":
                        robj = event.get("response")
                        if isinstance(robj, dict):
                            usage = _usage_from_payload(robj)
                            for out_item in robj.get("output") or []:
                                if (
                                    isinstance(out_item, dict)
                                    and out_item.get("type") == "image_generation_call"
                                    and isinstance(out_item.get("result"), str)
                                    and out_item["result"]
                                ):
                                    result_b64 = out_item["result"]
                if result_b64:
                    return base64.b64decode(result_b64), usage

    raise CodexImageGenerationError(last_error)


def _iter_spec_credentials(codex_model_spec: Any) -> list[tuple[Any, str | None]]:
    if codex_model_spec is None:
        return []
    pairs: list[tuple[Any, str | None]] = []
    cred = getattr(codex_model_spec, "credential", None)
    model = getattr(codex_model_spec, "model", None)
    if cred is not None:
        pairs.append((cred, model if isinstance(model, str) else None))
    for entry in getattr(codex_model_spec, "fallbacks", ()) or ():
        if isinstance(entry, tuple) and len(entry) == 2:
            pairs.append((entry[0], entry[1] if isinstance(entry[1], str) else None))
    return pairs


async def _try_credential(
    credential: Any,
    chat_model: str | None,
    *,
    image_model: str,
    prompt: str,
    options: dict[str, str],
) -> tuple[bytes, RequestUsage] | None:
    from app.core.secret_kinds import ApiKeySecret, OpenAICodexSecret

    provider = getattr(credential, "provider", "")
    secret = getattr(credential, "secret", None)
    base_url = getattr(credential, "base_url", None)

    # 1. CLIProxyAPI or personal subscription-gateway
    if (
        provider in {"cliproxyapi", "subscription_accounts", "openai_compatible"}
        and isinstance(base_url, str)
        and base_url
        and isinstance(secret, ApiKeySecret)
    ):
        return await _generate_via_gateway(
            base_url=base_url,
            api_key=secret.api_key.get_secret_value(),
            image_model=image_model,
            chat_model=chat_model,
            prompt=prompt,
            options=options,
        )

    # 2. Vault OpenAI Codex subscription
    source = getattr(credential, "credential_source", None)
    if source is not None:
        creds = await source.load()
        token = getattr(creds, "access_token", None)
        acct = getattr(creds, "account_id", None)
        if isinstance(token, str) and token:
            return await _generate_via_codex_responses(
                access_token=token,
                account_id=acct if isinstance(acct, str) else None,
                image_model=image_model,
                host_model=chat_model,
                prompt=prompt,
                options=options,
            )
    if isinstance(secret, OpenAICodexSecret):
        token = secret.access_token.get_secret_value()
        if token:
            return await _generate_via_codex_responses(
                access_token=token,
                account_id=getattr(secret, "account_id", None),
                image_model=image_model,
                host_model=chat_model,
                prompt=prompt,
                options=options,
            )

    return None


async def _try_db_fallbacks(
    deps: Any,
    *,
    image_model: str,
    prompt: str,
    options: dict[str, str],
) -> tuple[bytes, RequestUsage] | None:
    """Fallback when the agent's chat model runs on another vendor (e.g. Claude)."""
    org_id = getattr(deps, "organization_id", None)
    if org_id is None:
        return None
    person_id = getattr(deps, "run_person", None)

    try:
        from sqlalchemy import select

        from app.clients.subscription_gateway import configured_gateway
        from app.core.secret_kinds import ApiKeySecret, OpenAICodexSecret, SecretKind, unseal_secret
        from app.core.vault import VaultScope
        from app.db.models.credential import ModelProfile
        from app.db.session import get_db_context
        from app.repositories import member as member_repo
        from app.repositories import organization_secret_repo
        from app.services.openai_codex import VaultCodexCredentials
        from app.services.subscription_accounts import gateway_scope
    except Exception:
        return None

    try:
        async with get_db_context() as db:
            # A. Runner's personal subscription-gateway scope
            gateway = configured_gateway()
            if gateway is not None and person_id is not None:
                member = await member_repo.get(db, organization_id=org_id, user_id=person_id)
                if member is not None:
                    scope = gateway_scope(org_id, person_id, member.id)
                    accounts = await gateway.accounts(scope)
                    if any(a.provider == "codex" and not a.disabled for a in accounts):
                        return await _generate_via_gateway(
                            base_url=gateway.model_endpoint(scope),
                            api_key=gateway.token,
                            image_model=image_model,
                            chat_model=None,
                            prompt=prompt,
                            options=options,
                        )

            # B. Organization CLIProxyAPI or Vault Codex model profile
            rows = (
                await db.execute(
                    select(ModelProfile).where(
                        ModelProfile.organization_id == org_id,
                        ModelProfile.provider.in_(("cliproxyapi", "openai_codex")),
                    )
                )
            ).scalars().all()
            for profile in rows:
                if profile.secret_id is None:
                    continue
                secret_row = await organization_secret_repo.get(
                    db, profile.secret_id, organization_id=org_id
                )
                if secret_row is None:
                    continue
                unsealed = unseal_secret(
                    secret_row.sealed_secret,
                    kind=SecretKind(secret_row.kind),
                    scope=VaultScope.organization(org_id),
                    key_version=secret_row.key_version,
                )
                if (
                    profile.provider == "cliproxyapi"
                    and profile.base_url
                    and isinstance(unsealed, ApiKeySecret)
                ):
                    return await _generate_via_gateway(
                        base_url=profile.base_url,
                        api_key=unsealed.api_key.get_secret_value(),
                        image_model=image_model,
                        chat_model=profile.model,
                        prompt=prompt,
                        options=options,
                    )
                if profile.provider == "openai_codex" and isinstance(unsealed, OpenAICodexSecret):
                    source = VaultCodexCredentials(org_id, secret_row.id)
                    creds = await source.load()
                    return await _generate_via_codex_responses(
                        access_token=creds.access_token,
                        account_id=creds.account_id,
                        image_model=image_model,
                        host_model=profile.model,
                        prompt=prompt,
                        options=options,
                    )
    except CodexImageGenerationError:
        raise
    except Exception:
        logger.debug("Fallback subscription lookup for image generation did not resolve", exc_info=True)
    return None


async def generate_codex_subscription_image(
    *,
    deps: Any,
    model_id: str,
    prompt: str,
    tool_settings: dict[str, Any],
    codex_model_spec: Any = None,
) -> tuple[bytes, str, str]:
    """Generate an image via ChatGPT / Codex subscription, book usage, return (bytes, ext, mime)."""
    _, _, image_model = model_id.partition(":")
    image_model = image_model or "gpt-image-2.6"
    options = normalize_codex_image_options(tool_settings)

    await assert_ambient_budget()

    outcome: tuple[bytes, RequestUsage] | None = None
    for credential, chat_model in _iter_spec_credentials(codex_model_spec):
        outcome = await _try_credential(
            credential,
            chat_model,
            image_model=image_model,
            prompt=prompt,
            options=options,
        )
        if outcome is not None:
            break

    if outcome is None:
        outcome = await _try_db_fallbacks(
            deps,
            image_model=image_model,
            prompt=prompt,
            options=options,
        )

    if outcome is None:
        raise CodexSubscriptionUnavailable(
            "Подписка ChatGPT / Codex не подключена к этому агенту или организации."
        )

    image_bytes, usage = outcome
    record_ambient_usage(image_model, usage, CODEX_SUBSCRIPTION_PREFIX)
    ext, media_type = _EXT_MIME.get(options["output_format"], ("png", "image/png"))
    return image_bytes, ext, media_type
