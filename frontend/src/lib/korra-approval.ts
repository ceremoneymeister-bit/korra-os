/** These labels explain a decision. Authorization still lives on the server. */
const actions = new Map<string, string>([
  ["workspace_finance_update", "изменить данные финансового учёта"],
  ["workspace_finance_append", "добавить запись в финансовый учёт"],
  ["workspace_sheets_update", "изменить ячейки в таблице"],
  ["workspace_sheets_append", "добавить строки в таблицу"],
  ["send_channel_file", "отправить файл в чат"],
  ["send_chat_message", "отправить сообщение в чат"],
  ["send_message", "отправить сообщение"],
  ["send_email", "отправить письмо"],
  ["gmail_send_email", "отправить письмо через Gmail"],
  ["agenticos_invite_member", "отправить приглашение сотруднику"],
  ["agenticos_create_routine", "включить задание по расписанию"],
  ["agenticos_update_routine", "изменить задание по расписанию"],
  ["agenticos_delete_routine", "удалить задание из расписания"],
  ["agenticos_change_organization", "изменить настройки организации"],
  ["agenticos_change_deployment", "изменить настройки платформы"],
  ["agenticos_publish_agent", "опубликовать новую версию агента"],
  ["agenticos_publish_workflow", "опубликовать сценарий"],
  ["agenticos_create_app_public_link", "открыть доступ по публичной ссылке"],
  ["agenticos_run_workflow", "запустить сценарий"],
  ["run_workflow", "запустить сценарий"],
  ["execute", "выполнить команду в рабочей среде"],
  ["web_fetch", "открыть страницу"],
]);
const fields = new Map<string, string>([
  ["to", "Кому"], ["recipient", "Получатель"], ["recipients", "Получатели"],
  ["cc", "Копия"], ["bcc", "Скрытая копия"], ["subject", "Тема"],
  ["body", "Содержание"], ["message", "Сообщение"], ["text", "Текст"],
  ["chat_id", "Номер чата"], ["chat", "Чат"], ["channel", "Канал"],
  ["channel_id", "Номер канала"], ["file_id", "Номер файла"], ["amount", "Сумма"],
  ["currency", "Валюта"], ["spreadsheet_id", "Номер таблицы"],
  ["range", "Лист и ячейки"], ["expected", "Сейчас"], ["values", "Новые значения"],
  ["url", "Ссылка"], ["command", "Команда"], ["title", "Название"], ["description", "Описание"],
]);

export function korraAction(name: string): string | undefined {
  return actions.get(name);
}

export function korraField(name: string, locale: string, fallback: (s: string) => string) {
  return locale === "ru" ? fields.get(name) ?? fallback(name) : fallback(name);
}

export function korraSummary(name: string, args: Record<string, unknown>): string | null {
  const value = (key: string) => (typeof args[key] === "string" ? args[key] : "");
  if (name === "workspace_finance_update" || name === "workspace_finance_append") {
    const cells = value("range");
    if (!cells || !Array.isArray(args.values)) return null;
    return [cells, args.values.map(row => Array.isArray(row) ? row.join(" · ") : "").join(" / ")].join(" → ");
  }
  if (name === "send_chat_message" || name === "send_message" || name === "send_email" || name === "gmail_send_email") {
    const who = value("recipient") || value("to") || value("chat");
    return [who, value("subject") || value("text") || value("message")].filter(Boolean).join(" · ") || null;
  }
  return null;
}
