"""What a channel bot says around an answer, in the language of whoever it says it to.

The agent already answers in the person's language: the model writes it. The words
the platform layer adds around that answer - the rating card, `/help`, the link
invitation, an apology for an empty answer - were English for everybody, so a team
working in French read a French answer framed by English buttons.

**Which language.** The linked member's console language (`users.locale`), the
choice the welcome direct message already reads; else the language the platform
reported for the sender, where an adapter passes one on (Discord's interaction
`locale`); else English.

**One catalog, English required.** Every phrase has its English text, and a
translation is looked up phrase by phrase: one the catalog lacks falls back to
English, as a console string missing from a locale's catalog does. A phrase is
written once with its placeholders, and `tests/test_channel_i18n.py` holds every
translation to the same placeholders as the English.

Only what the person in the chat reads belongs here. What the model reads (tool
results, prompt parts) stays English - the model answers in the person's language
regardless - and what an operator reads in the console is the console's to translate.
"""

from typing import get_args
from uuid import UUID

from sqlalchemy.ext.asyncio import AsyncSession

from app.db.models.channel_bot import ChannelBot
from app.repositories import channel_identity_repo, user_repo
from app.schemas.user import ConsoleLocale
from app.services.channels.identity_scope import identity_scope

DEFAULT_LOCALE: ConsoleLocale = "en"

LOCALES: frozenset[str] = frozenset(get_args(ConsoleLocale))
"""The console's languages - a channel phrase can be translated into any of them."""

PHRASES: dict[str, dict[str, str]] = {
    "bot.unavailable": {
        "en": "This bot is not available.",
        "fr": "Ce bot n'est pas disponible.",
    },
    "ask.channel_unreadable": {
        "en": "Could not read this channel. Try again.",
        "fr": "Impossible de lire ce salon. Réessayez.",
    },
    "ask.not_posted": {
        "en": "Could not post your question. Try again.",
        "fr": "Impossible de publier votre question. Réessayez.",
    },
    "command.start": {
        "en": "Welcome! I'm {bot}. How can I help you today?\n\nUse /help to see available commands.",
        "fr": (
            "Bienvenue ! Je suis {bot}. Comment puis-je vous aider ?\n\n"
            "Envoyez /help pour voir les commandes disponibles."
        ),
    },
    "command.help": {
        "en": "Available commands:",
        "fr": "Commandes disponibles :",
    },
    "command.start.about": {
        "en": "Say hello",
        "fr": "Dire bonjour",
    },
    "command.agents.about": {
        "en": "Who answers here, and what it does",
        "fr": "Qui répond ici, et ce qu'il fait",
    },
    "command.new.about": {
        "en": "Start a new conversation",
        "fr": "Commencer une nouvelle conversation",
    },
    "command.status.about": {
        "en": "Show the state of your latest task in this thread",
        "fr": "Afficher l'état de votre dernière tâche dans ce fil",
    },
    "command.stop.about": {
        "en": "Stop your active task before its next model request",
        "fr": "Arrêter votre tâche en cours avant sa prochaine requête au modèle",
    },
    "command.link.about": {
        "en": "Connect your chat account to your account",
        "fr": "Relier votre compte de messagerie à votre compte",
    },
    "command.unlink.about": {
        "en": "Disconnect your account",
        "fr": "Délier votre compte",
    },
    "command.help.about": {
        "en": "Show the commands",
        "fr": "Afficher les commandes",
    },
    "command.status.latest": {
        "en": "Your latest task in this thread: {status}.",
        "fr": "Votre dernière tâche dans ce fil : {status}.",
    },
    "run.status.running": {
        "en": "running",
        "fr": "en cours",
    },
    "run.status.completed": {
        "en": "completed",
        "fr": "terminée",
    },
    "run.status.failed": {
        "en": "failed",
        "fr": "en échec",
    },
    "run.status.cancelled": {
        "en": "cancelled",
        "fr": "annulée",
    },
    "run.status.awaiting_approval": {
        "en": "waiting for approval",
        "fr": "en attente d'approbation",
    },
    "run.status.awaiting_answer": {
        "en": "waiting for an answer",
        "fr": "en attente d'une réponse",
    },
    "run.status.budget_exceeded": {
        "en": "stopped (budget exceeded)",
        "fr": "arrêtée (budget dépassé)",
    },
    "run.status.guardrail_blocked": {
        "en": "blocked by a guardrail",
        "fr": "bloquée par un garde-fou",
    },
    "run.status.loop_stopped": {
        "en": "stopped (it was looping)",
        "fr": "arrêtée (elle tournait en boucle)",
    },
    "command.stop.requested": {
        "en": (
            "Stop requested. I will stop before the next model request; "
            "an action already in progress may still finish."
        ),
        "fr": (
            "Arrêt demandé. Je m'arrêterai avant la prochaine requête au modèle ; "
            "une action déjà en cours peut encore se terminer."
        ),
    },
    "command.stop.not_running": {
        "en": "That task is {status}; it is not actively running.",
        "fr": "Cette tâche est {status} ; elle n'est pas en cours d'exécution.",
    },
    "command.no_task": {
        "en": "You have no task in this thread.",
        "fr": "Vous n'avez aucune tâche dans ce fil.",
    },
    "command.agents.none": {
        "en": "No agent answers on this bot yet - ask an administrator to add one.",
        "fr": "Aucun agent ne répond encore sur ce bot - demandez à un administrateur d'en ajouter un.",
    },
    "command.agents.described": {
        "en": "I am {agent}: {description}\nAsk me anything, or send /new to start over.",
        "fr": (
            "Je suis {agent} : {description}\n"
            "Posez-moi votre question, ou envoyez /new pour recommencer."
        ),
    },
    "command.agents.named": {
        "en": "I am {agent}.\nAsk me anything, or send /new to start over.",
        "fr": "Je suis {agent}.\nPosez-moi votre question, ou envoyez /new pour recommencer.",
    },
    "command.new": {
        "en": "New conversation started! How can I help you?",
        "fr": "Nouvelle conversation ! Comment puis-je vous aider ?",
    },
    "command.failed": {
        "en": "A system error occurred. Please try again later.",
        "fr": "Une erreur système s'est produite. Réessayez plus tard.",
    },
    "command.unlinked": {
        "en": "Your account has been unlinked.",
        "fr": "Votre compte a été délié.",
    },
    "link.invitation": {
        "en": "Connect your account to start: {url}\n\nThe link is yours alone and expires shortly.",
        "fr": (
            "Reliez votre compte pour commencer : {url}\n\n"
            "Ce lien n'est valable que pour vous et expire bientôt."  # codespell:ignore lien
        ),
    },
    "link.instruction": {
        "en": (
            "To connect your account, open a direct message with this bot and send `link` "
            "(without a slash). Open the private connection link while signed in to AgenticOS, "
            "then return here and ask again. Do not post the connection link in a channel."
        ),
        "fr": (
            "Pour relier votre compte, ouvrez une conversation privée avec ce bot et envoyez "
            "`link` (sans barre oblique). Ouvrez le lien de connexion privé en étant connecté "  # codespell:ignore lien
            "à AgenticOS, puis revenez ici et reposez votre question. Ne publiez pas ce lien "  # codespell:ignore lien
            "dans un canal."
        ),
    },
    "answer.needs_approval": {
        "en": "That needs approval before it can run - decide it here: {url}",
        "fr": "Cette action doit être approuvée avant de s'exécuter - décidez ici : {url}",
    },
    "answer.needs_approval_of_run": {
        "en": "That needs approval before it can run: {url}",
        "fr": "Cette action doit être approuvée avant de s'exécuter : {url}",
    },
    "answer.question": {
        "en": "I have a question for you before I go on.",
        "fr": "J'ai une question à vous poser avant de continuer.",
    },
    "answer.budget": {
        "en": "This assistant has reached its usage limit.",
        "fr": "Cet assistant a atteint sa limite d'utilisation.",  # codespell:ignore limite
    },
    "answer.loop": {
        "en": (
            "I kept repeating the same steps without getting anywhere, so I stopped. "
            "Try asking in a different way."
        ),
        "fr": (
            "Je répétais les mêmes étapes sans avancer, alors je me suis arrêté. "
            "Essayez de formuler la demande autrement."
        ),
    },
    "answer.empty": {
        "en": "Sorry, I could not produce an answer to that. Please try again.",
        "fr": "Désolé, je n'ai pas pu produire de réponse. Réessayez.",
    },
    "feedback.question": {
        "en": "Was this answer helpful? A linked AgenticOS account is required to rate.",
        "fr": "Cette réponse vous a-t-elle aidé ? Un compte AgenticOS relié est nécessaire pour noter.",
    },
    "feedback.helpful": {
        "en": "Helpful",
        "fr": "Utile",
    },
    "feedback.not_helpful": {
        "en": "Not helpful",
        "fr": "Pas utile",
    },
    "feedback.helpful.label": {
        "en": "This answer was helpful",
        "fr": "Cette réponse était utile",
    },
    "feedback.not_helpful.label": {
        "en": "This answer was not helpful",
        "fr": "Cette réponse n'était pas utile",
    },
    "feedback.thanks": {
        "en": "Thanks for rating this answer.",
        "fr": "Merci d'avoir noté cette réponse.",
    },
    "feedback.what_was_wrong": {
        "en": "What was wrong?",
        "fr": "Quel était le problème ?",
    },
    "feedback.tell_builders": {
        "en": "Tell the agent's builders",
        "fr": "Dites-le à l'équipe qui construit l'agent",
    },
    "feedback.comment_required": {
        "en": "Say what was wrong, or leave the card as it is.",
        "fr": "Dites ce qui n'allait pas, ou laissez la carte telle quelle.",
    },
    "feedback.send": {
        "en": "Send",
        "fr": "Envoyer",
    },
    "feedback.skip": {
        "en": "Skip",
        "fr": "Passer",
    },
    "feedback.comment_kept": {
        "en": "Thanks - that goes to the agent's builders.",
        "fr": "Merci - c'est transmis à l'équipe qui construit l'agent.",
    },
    "feedback.comment_not_saved": {
        "en": "Your comment was not saved. A current thumbs-down is required.",
        "fr": "Votre commentaire n'a pas été enregistré. Il faut un pouce vers le bas actif.",
    },
    "feedback.rating_saved": {
        "en": "Your rating was saved.",
        "fr": "Votre note a été enregistrée.",
    },
    "feedback.rating_not_saved": {
        "en": "Your rating was not saved. This answer is no longer available to rate.",
        "fr": "Votre note n'a pas été enregistrée. Cette réponse ne peut plus être notée.",
    },
    "feedback.no_comment": {
        "en": "There was no comment to keep.",
        "fr": "Il n'y avait aucun commentaire à enregistrer.",
    },
    "feedback.comment_not_kept_discord": {
        "en": (
            "That comment could not be kept. If your Discord account is not linked yet, "
            "run /link and try again."
        ),
        "fr": (
            "Ce commentaire n'a pas pu être enregistré. Si votre compte Discord n'est pas "
            "encore relié, lancez /link et réessayez."
        ),
    },
    # What the message being written says while the agent works and there is
    # nothing to read yet (`live_reply`). A tool's line is `status.tool.<tool id>`,
    # named after what it does rather than the tool: "create_chart" is our
    # vocabulary, not the person's. A tool without one says `status.working`.
    "status.thinking": {
        "en": "is thinking…",
        "fr": "réfléchit…",
    },
    "status.on_it": {
        "en": "On it.",
        "fr": "Je m'en charge.",
    },
    "status.working": {
        "en": "Working on it…",
        "fr": "Je m'en occupe…",
    },
    "status.summarising": {
        "en": "Summarising earlier messages… The conversation is approaching the model's context limit.",
        "pl": "Podsumowuję wcześniejsze wiadomości… Rozmowa zbliża się do limitu kontekstu modelu.",
        "fr": "Résumé des messages précédents en cours… La conversation approche de la limite de contexte du modèle.",  # codespell:ignore approche,limite
        "de": "Ältere Nachrichten werden zusammengefasst… Das Gespräch nähert sich dem Kontextlimit.",
        "nl": "Eerdere berichten worden samengevat… Het gesprek nadert de contextlimiet van het model.",
        "pt": "Resumindo mensagens anteriores… A conversa está chegando ao limite de contexto do modelo.",  # codespell:ignore limite
        "tr": "Önceki mesajlar özetleniyor… Sohbet, modelin bağlam sınırına yaklaşıyor.",  # codespell:ignore modelin
        "uk": "Підсумовую попередні повідомлення… Розмова наближається до межі контексту моделі.",
        "vi": "Đang tóm tắt các tin nhắn trước… Cuộc trò chuyện sắp đạt giới hạn ngữ cảnh của mô hình.",
    },
    "status.summarised": {
        "en": "Earlier messages summarised",
        "pl": "Podsumowano wcześniejsze wiadomości",
        "fr": "Messages précédents résumés",
        "de": "Ältere Nachrichten zusammengefasst",
        "nl": "Eerdere berichten samengevat",
        "pt": "Mensagens anteriores resumidas",
        "tr": "Önceki mesajlar özetlendi",
        "uk": "Попередні повідомлення підсумовано",
        "vi": "Đã tóm tắt các tin nhắn trước",
    },
    "status.summary_failed": {
        "en": "Couldn't summarise earlier messages",
        "pl": "Nie udało się podsumować wcześniejszych wiadomości",
        "fr": "Impossible de résumer les messages précédents",
        "de": "Ältere Nachrichten konnten nicht zusammengefasst werden",
        "nl": "Eerdere berichten konden niet worden samengevat",
        "pt": "Não foi possível resumir as mensagens anteriores",
        "tr": "Önceki mesajlar özetlenemedi",
        "uk": "Підсумок попередніх повідомлень створити не вдалося",
        "vi": "Không thể tóm tắt các tin nhắn trước",
    },
    "status.preparing_answer": {
        "en": "Preparing the answer…",
        "fr": "Je prépare la réponse…",
    },
    "status.elapsed": {
        "en": "{minutes}m {seconds}s · {steps} steps finished",
        "fr": "{minutes} min {seconds} s · {steps} étapes terminées",
    },
    "status.live_view": {
        "en": "Watch or take over",
        "fr": "Suivre ou prendre la main",
    },
    "status.needs_you": {
        "en": "Needs you: {detail}",
        "fr": "Action requise : {detail}",
    },
    "status.browser_held": {
        "en": "{who} has the browser",
        "fr": "{who} a la main sur le navigateur",
    },
    "status.someone": {
        "en": "Someone",
        "fr": "Quelqu'un",
    },
    "status.tool.search_knowledge": {
        "en": "Looking through the knowledge base…",
        "fr": "Je consulte la base de connaissances…",
    },
    "status.tool.web_search": {
        "en": "Searching the web…",
        "fr": "Je cherche sur le web…",
    },
    "status.tool.create_chart": {
        "en": "Drawing a chart…",
        "fr": "Je trace un graphique…",
    },
    "status.tool.run_python": {
        "en": "Running some code…",
        "fr": "J'exécute du code…",
    },
    "status.tool.run_shell": {
        "en": "Running a command…",
        "fr": "J'exécute une commande…",
    },
    "status.tool.search_documents": {
        "en": "Looking through the documents…",
        "fr": "Je consulte les documents…",
    },
    "status.tool.web_fetch": {
        "en": "Reading a web page…",
        "fr": "Je lis une page web…",
    },
    "status.tool.browse_web": {
        "en": "Browsing the web…",
        "fr": "Je navigue sur le web…",
    },
    "status.tool.generate_image": {
        "en": "Drawing an image…",
        "fr": "Je crée une image…",
    },
    "status.tool.generate_speech": {
        "en": "Recording the audio…",
        "fr": "J'enregistre l'audio…",
    },
    "status.tool.generate_video": {
        "en": "Making the video…",
        "fr": "Je réalise la vidéo…",
    },
    "status.tool.publish_artifact": {
        "en": "Building a page…",
        "fr": "Je construis une page…",
    },
    "status.tool.search_conversations": {
        "en": "Looking through earlier conversations…",
        "fr": "Je consulte les conversations précédentes…",
    },
    "status.tool.read_context": {
        "en": "Reading the background notes…",
        "fr": "Je lis les notes de contexte…",
    },
    "status.tool.execute": {
        "en": "Running a command…",
        "fr": "J'exécute une commande…",
    },
    "status.tool.read_file": {
        "en": "Reading a file…",
        "fr": "Je lis un fichier…",
    },
    "status.tool.write_file": {
        "en": "Writing a file…",
        "fr": "J'écris un fichier…",
    },
    "status.tool.edit_file": {
        "en": "Editing a file…",
        "fr": "Je modifie un fichier…",
    },
    "status.tool.task": {
        "en": "Asking a specialist…",
        "fr": "Je consulte un spécialiste…",
    },
    "status.tool.ask_user_question": {
        "en": "Preparing a question…",
        "fr": "Je prépare une question…",
    },
}


_KORRA_RU_PHRASES: dict[str, str] = {
    'bot.unavailable': 'Этот бот сейчас недоступен.',
    'ask.channel_unreadable': 'Не удалось прочитать чат. Попробуйте ещё раз.',
    'ask.not_posted': 'Не удалось отправить вопрос. Попробуйте ещё раз.',
    'command.start': 'Здравствуйте! На связи {bot}. Чем помочь?\n\nНапишите задачу текстом, отправьте голосовое или прикрепите файл. Список команд - /help.',
    'command.help': 'Доступные команды:',
    'command.start.about': 'Начать работу',
    'command.agents.about': 'Кто отвечает в чате и что умеет',
    'command.new.about': 'Начать новый диалог',
    'command.status.about': 'Показать статус текущей задачи',
    'command.stop.about': 'Остановить текущую задачу',
    'command.link.about': 'Привязать аккаунт чата к кабинету',
    'command.unlink.about': 'Отвязать аккаунт',
    'command.help.about': 'Показать список команд',
    'command.status.latest': 'Ваша последняя задача в этом чате: {status}.',
    'run.status.running': 'выполняется',
    'run.status.completed': 'завершена',
    'run.status.failed': 'завершилась с ошибкой',
    'run.status.cancelled': 'отменена',
    'run.status.awaiting_approval': 'ожидает подтверждения',
    'run.status.awaiting_answer': 'ожидает вашего ответа',
    'run.status.budget_exceeded': 'остановлена (исчерпан лимит)',
    'run.status.guardrail_blocked': 'остановлена правилом безопасности',
    'run.status.loop_stopped': 'остановлена (зацикливание шагов)',
    'command.stop.requested': 'Запрос на остановку принят. Остановлюсь перед следующим шагом модели; уже запущенное действие может завершиться.',
    'command.stop.not_running': 'Эта задача уже {status} и сейчас не выполняется.',
    'command.no_task': 'В этом чате пока нет запущенных вами задач.',
    'command.agents.none': 'К этому боту пока не подключён агент - обратитесь к администратору.',
    'command.agents.described': 'На связи {agent}: {description}\nНапишите ваш вопрос или отправьте /new, чтобы начать новый диалог.',
    'command.agents.named': 'На связи {agent}.\nНапишите ваш вопрос или отправьте /new, чтобы начать новый диалог.',
    'command.new': 'Начат новый диалог! Чем помочь?',
    'command.failed': 'Произошла системная ошибка. Пожалуйста, попробуйте чуть позже.',
    'command.unlinked': 'Ваш аккаунт отвязан.',
    'link.invitation': 'Привяжите ваш аккаунт к кабинету, чтобы начать работу:\n{url}\n\nСсылка персональная и действует несколько минут.',
    'link.instruction': 'Чтобы привязать аккаунт, откройте личный чат с этим ботом и отправьте `link` (без косой черты). Перейдите по персональной ссылке, войдя в кабинет KORRA OS, затем вернитесь сюда и повторите запрос. Не пересылайте ссылку привязки в общие чаты.',
    'answer.needs_approval': 'Для выполнения требуется подтверждение - откройте: {url}',
    'answer.needs_approval_of_run': 'Для выполнения требуется подтверждение: {url}',
    'answer.question': 'Уточните, пожалуйста, перед тем как я продолжу.',
    'answer.budget': 'Достигнут лимит использования помощника.',
    'answer.loop': 'Шаги начали повторяться без продвижения к результату, поэтому я остановился. Попробуйте сформулировать задачу иначе.',
    'answer.empty': 'Не удалось сформировать ответ. Пожалуйста, попробуйте ещё раз.',
    'feedback.question': 'Ответ помог? Для оценки нужен привязанный аккаунт кабинета.',
    'feedback.helpful': 'Полезно',
    'feedback.not_helpful': 'Не помогло',
    'feedback.helpful.label': 'Ответ был полезен',
    'feedback.not_helpful.label': 'Ответ не помог',
    'feedback.thanks': 'Спасибо за оценку ответа.',
    'feedback.what_was_wrong': 'Что было не так?',
    'feedback.tell_builders': 'Написать разработчикам агента',
    'feedback.comment_required': 'Напишите, что было не так, или оставьте карточку без изменений.',
    'feedback.send': 'Отправить',
    'feedback.skip': 'Пропустить',
    'feedback.comment_kept': 'Спасибо - комментарий передан команде настройки агента.',
    'feedback.comment_not_saved': 'Комментарий не сохранён: сначала поставьте отметку «Не помогло».',
    'feedback.rating_saved': 'Оценка сохранена.',
    'feedback.rating_not_saved': 'Оценка не сохранена: этот ответ уже недоступен для оценки.',
    'feedback.no_comment': 'Текст комментария пуст.',
    'feedback.comment_not_kept_discord': 'Не удалось сохранить комментарий. Если аккаунт ещё не привязан, отправьте /link и попробуйте снова.',
    'status.thinking': 'думает…',
    'status.summarising': 'Сжимаю предыдущие сообщения... Диалог приближается к лимиту контекста модели.',
    'status.summarised': 'Предыдущие сообщения сжаты в сводку',
    'status.summary_failed': 'Не удалось сжать предыдущие сообщения',
    'status.on_it': 'Принято в работу.',
    'status.working': 'Работаю над задачей…',
    'status.preparing_answer': 'Готовлю ответ…',
    'status.elapsed': '{minutes} мин {seconds} с · выполнено шагов: {steps}',
    'status.live_view': 'Открыть ход работы',
    'status.needs_you': 'Требуется ваше участие: {detail}',
    'status.browser_held': 'Браузер занят ({who})',
    'status.someone': 'Сотрудник',
    'status.tool.search_knowledge': 'Ищу в базе знаний…',
    'status.tool.web_search': 'Ищу информацию в сети…',
    'status.tool.create_chart': 'Строю график…',
    'status.tool.run_python': 'Выполняю расчёт…',
    'status.tool.run_shell': 'Выполняю команду…',
    'status.tool.search_documents': 'Проверяю документы…',
    'status.tool.web_fetch': 'Читаю веб-страницу…',
    'status.tool.browse_web': 'Открываю страницу в браузере…',
    'status.tool.generate_image': 'Создаю изображение…',
    'status.tool.generate_speech': 'Готовлю аудиозапись…',
    'status.tool.generate_video': 'Собираю видео…',
    'status.tool.publish_artifact': 'Собираю документ…',
    'status.tool.search_conversations': 'Проверяю прошлые обсуждения…',
    'status.tool.read_context': 'Читаю правила и контекст…',
    'status.tool.execute': 'Выполняю команду…',
    'status.tool.read_file': 'Читаю файл…',
    'status.tool.write_file': 'Записываю файл…',
    'status.tool.edit_file': 'Обновляю файл…',
    'status.tool.task': 'Подключаю профильного помощника…',
    'status.tool.ask_user_question': 'Формулирую уточняющий вопрос…',
}

for _korra_k, _korra_v in _KORRA_RU_PHRASES.items():
    if _korra_k in PHRASES and {
        _f for _, _f, _, _ in __import__("string").Formatter().parse(_korra_v) if _f
    } == {
        _f
        for _, _f, _, _ in __import__("string")
        .Formatter()
        .parse(PHRASES[_korra_k][DEFAULT_LOCALE])
        if _f
    }:
        PHRASES[_korra_k]["ru"] = _korra_v


def locale_or_default(locale: str | None) -> str:
    """A console language from what a person or a platform stated, else English.

    Takes a region-tagged tag as platforms send it (`fr-FR`, `pt_BR`) by its language.
    """
    if not locale:
        return DEFAULT_LOCALE
    language = locale.replace("_", "-").split("-", 1)[0].lower()
    return language if language in LOCALES else DEFAULT_LOCALE


def phrase(key: str, locale: str | None = None, **params: str) -> str:
    """A catalog phrase in `locale`, or in English where it is not translated.

    An unknown key raises `KeyError`: it is a typo in this repository, not a
    phrase a translator has yet to reach.
    """
    texts = PHRASES[key]
    template = texts.get(locale_or_default(locale)) or texts[DEFAULT_LOCALE]
    return template.format(**params) if params else template


async def member_locale(db: AsyncSession, user_id: UUID | None, reported: str | None = None) -> str:
    """The language a linked member chose for the console, else `reported`, else English."""
    user = await user_repo.get_by_id(db, user_id) if user_id is not None else None
    if user is not None and user.locale:
        return locale_or_default(user.locale)
    return locale_or_default(reported)


async def sender_locale(
    db: AsyncSession,
    bot: ChannelBot,
    platform: str,
    platform_user_id: str,
    reported: str | None = None,
) -> str:
    """The language of a chat account's linked member, else `reported`, else English.

    For a button press or a form, which arrives without the identity a message
    resolves: only the language is read, so no membership is required.
    """
    identity = (
        await channel_identity_repo.get_by_platform_user(
            db, platform, platform_user_id, **identity_scope(bot)
        )
        if platform_user_id
        else None
    )
    return await member_locale(db, identity.user_id if identity is not None else None, reported)
