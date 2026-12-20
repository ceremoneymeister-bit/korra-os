export const ru = {
  welcome:
    "Подтверждайте действия агентов и отвечайте на их вопросы с телефона.",
  savedServers: "Сохранённые серверы",
  scan: "Сканировать код",
  enterAddress: "Ввести адрес",
  pairingHint:
    "На компьютере откройте KorraOS и перейдите в «Настройки» → «Мобильное приложение».",
  noServer: "У меня нет сервера",
  back: "Назад",
  noServerTitle: "Ещё нет сервера?",
  serverExplanation:
    "KorraOS работает на сервере. Подключитесь к нему, чтобы агенты могли связываться с вами на телефоне.",
  workServer:
    "Если KorraOS уже работает в вашей компании, попросите администратора дать адрес сервера или QR-код для подключения.",
  personalServer:
    "Для личной работы начните с приложения для компьютера - оно запускает KorraOS локально. Для подключения телефона нужна KorraOS на сервере, доступном по сети.",
  downloadDesktop: "Скачать приложение для компьютера",
  downloadHint:
    "Страница загрузки откроется в браузере. Поддерживаются macOS, Windows и Linux.",
  yourServer: "Ваш сервер",
  serverAddress: "Адрес сервера",
  serverName: "Название сервера",
  optional: "(необязательно)",
  serverNameExample: "Рабочий или личный",
  serverAddressHint:
    "Укажите адрес, по которому вы открываете KorraOS в браузере. Войти в аккаунт можно на следующем экране.",
  continue: "Продолжить",
  noCamera: "На этом устройстве нет камеры. Введите адрес сервера вручную.",
  cameraDenied: "Разрешите KorraOS доступ к камере и отсканируйте код снова.",
  downloadError:
    "Не удалось открыть страницу загрузки. Откройте её на компьютере:",
  remove: "Убрать",
};

const serverErrors = new Map([
  [
    "Enter the address of your AgenticOS server.",
    "Введите адрес сервера KorraOS.",
  ],
  [
    "That code is not an AgenticOS pairing code.",
    "Это не QR-код для подключения к KorraOS.",
  ],
  ["That pairing code names no server.", "В QR-коде нет адреса сервера."],
  ["That pairing code carries no code.", "В QR-коде нет кода подключения."],
  [
    "Your organization manages which server this app connects to.",
    "Сервер для этого приложения задаёт ваша организация.",
  ],
  [
    "Your organization manages the app lock.",
    "Блокировкой приложения управляет ваша организация.",
  ],
  [
    "Switch to another server before removing this one.",
    "Переключитесь на другой сервер, прежде чем убрать этот.",
  ],
  [
    "Give this server a name of 1 to 80 characters.",
    "Название сервера должно содержать от 1 до 80 символов.",
  ],
  [
    "Use a different hostname for each saved server. Cookies are shared across ports on the same host.",
    "Укажите разные имена хостов для сохранённых серверов. Файлы cookie общие для всех портов одного хоста.",
  ],
  [
    "You can save up to 20 servers. Remove one before adding another.",
    "Можно сохранить до 20 серверов. Уберите один, прежде чем добавлять новый.",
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
    return `Не удалось открыть ${timeout[1]}. Проверьте подключение и повторите или укажите другой сервер.`;
  return text.replace(
    /^(.+) (?:is not a web address(?:\.|: the shell opens http and https servers\.)|names no host\.)$/,
    "Некорректный адрес сервера: $1",
  );
}
