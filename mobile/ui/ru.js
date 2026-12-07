export const ru = {
  welcome:
    "Отвечайте на вопросы агентов и согласовывайте их действия с телефона.",
  savedServers: "Сохранённые серверы",
  scan: "Сканировать QR-код",
  enterAddress: "Ввести адрес",
  pairingHint:
    "На компьютере откройте AgenticOS и перейдите в «Настройки → Мобильное приложение».",
  noServer: "У меня нет сервера",
  back: "Назад",
  noServerTitle: "Где взять адрес сервера?",
  serverExplanation:
    "AgenticOS работает на сервере. Подключитесь к нему, чтобы агенты могли обращаться к вам через телефон.",
  workServer:
    "Если AgenticOS уже есть в вашей компании, попросите администратора дать вам адрес сервера или QR-код.",
  personalServer:
    "Для личной работы можно установить AgenticOS на компьютер. Чтобы пользоваться агентами с телефона, нужен сервер, доступный с телефона.",
  downloadDesktop: "Скачать приложение для компьютера",
  downloadHint:
    "Страница загрузки откроется в браузере. Поддерживаются macOS, Windows и Linux.",
  yourServer: "Ваш сервер",
  serverAddress: "Адрес сервера",
  serverName: "Название сервера",
  optional: "(необязательно)",
  serverNameExample: "Рабочий или личный",
  serverAddressHint:
    "Укажите адрес, по которому открываете AgenticOS в браузере. Войти в аккаунт можно будет на следующем экране.",
  continue: "Продолжить",
  noCamera: "На этом устройстве нет камеры. Введите адрес сервера вручную.",
  cameraDenied: "Разрешите AgenticOS доступ к камере и попробуйте снова.",
  downloadError:
    "Не удалось открыть страницу загрузки. Откройте её на компьютере:",
  remove: "Удалить",
};

const serverErrors = new Map([
  [
    "Enter the address of your AgenticOS server.",
    "Введите адрес сервера AgenticOS.",
  ],
  [
    "That code is not an AgenticOS pairing code.",
    "Это не QR-код для подключения к AgenticOS.",
  ],
  ["That pairing code names no server.", "В QR-коде нет адреса сервера."],
  ["That pairing code carries no code.", "В QR-коде нет ключа подключения."],
  [
    "Your organization manages which server this app connects to.",
    "Сервер для этого приложения задаёт ваша организация.",
  ],
  [
    "Switch to another server before removing this one.",
    "Переключитесь на другой сервер, прежде чем удалить этот.",
  ],
  [
    "Give this server a name of 1 to 80 characters.",
    "Название сервера должно содержать от 1 до 80 символов.",
  ],
  [
    "Use a different hostname for each saved server. Cookies are shared across ports on the same host.",
    "Укажите разные имена хостов для сохранённых серверов. Файлы cookie общие для всех портов одного хоста.",
  ],
]);

export function russianServerError(text) {
  const known = serverErrors.get(text);
  if (known) return known;
  if (
    text.endsWith(
      "would send your sign-in in the clear. Use https for a server that is not on this machine.",
    )
  ) {
    return "Используйте HTTPS, чтобы данные для входа передавались в зашифрованном виде.";
  }
  const timeout =
    /^Could not load (.+)\. Check your connection, then try again or enter another server\.$/.exec(
      text,
    );
  if (timeout)
    return `Не удалось открыть ${timeout[1]}. Проверьте подключение и повторите попытку или укажите другой сервер.`;
  return text.replace(
    /^(.+) (?:is not a web address(?:\.|: the shell opens http and https servers\.)|names no host\.)$/,
    "Некорректный адрес сервера: $1",
  );
}
