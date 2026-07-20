# tsmax

Неофициальный Bun/TypeScript-клиент внутреннего API мессенджера MAX. Это TypeScript-форк
[PyMax](https://github.com/skar404/pymax), ориентированный на вход от имени обычного пользователя,
SMS- и QR-аутентификацию, сообщения, чаты, контакты и вложения.

> Это не официальный SDK MAX. Внутренний протокол может измениться без предупреждения. Используйте
> проект только для собственных аккаунтов и сценариев, которые не нарушают правила сервиса и закон.

## Требования

- Bun 1.3.0 или новее;
- Node.js не нужен и не поддерживается как runtime;
- Bun используется и как runtime, и как пакетный менеджер;
- ESLint проверяет код, Prettier отвечает за форматирование.

## Установка

```bash
bun add tsmax
```

До публикации пакета можно подключить локальный checkout:

```bash
bun add ../tsmax
```

## SMS-вход

```ts
import { Client } from "tsmax";

const client = new Client({
  phone: "+79990000000",
  smsCodeProvider: (phone) => prompt(`Код из SMS для ${phone}:`) ?? "",
  passwordProvider: (hint) => prompt(`Пароль 2FA${hint ? ` (${hint})` : ""}:`) ?? "",
});

client.onStart(async (app) => {
  console.log(`Вошли как ${app.me?.contact.id}`);
  await app.sendMessage({ chatId: 123456789n, text: "Привет из **tsmax**" });
});

await client.start();
```

`start()` держит клиент подключённым до закрытия соединения. Для корректной остановки вызовите
`await client.stop()`.

## QR-вход

```ts
import { WebClient } from "tsmax";

const client = new WebClient({
  qrHandler: (link) => console.log("Откройте QR-ссылку:", link),
});

await client.start();
```

Стандартный QR-handler выводит QR-код прямо в терминал.

## События

```ts
client.onMessage(
  async (message) => {
    if (message.text === "/ping") await message.reply("pong");
  },
  (message) => message.chatId !== null,
);

client.onMessageEdit((message) => console.log("Изменено:", message.text));
client.onTyping((event) => console.log(event.userId, event.typing));
client.onDisconnect((error, reconnect) => console.error(error.message, { reconnect }));
```

Все идентификаторы пользователей, чатов и сообщений представлены как `bigint`. Передавайте литералы
с суффиксом `n` и превращайте их в строки перед JSON-сериализацией.

## Вложения

```ts
import { File, Photo, Video } from "tsmax/files";

await client.sendMessage({
  chatId: 123456789n,
  text: "Файлы",
  attachments: [
    new Photo({ path: "./photo.jpg" }),
    new Video({ path: "./clip.mp4" }),
    new File({ path: "./report.pdf" }),
  ],
});
```

Для видео и файлов клиент ждёт серверное событие о завершении обработки, как PyMax.

## Сессии PyMax

По умолчанию используется SQLite-файл `session.db`. Схема и миграции совместимы с PyMax 2.3.1:
существующую базу можно открыть из обоих клиентов. Значения `sync_state` и токены сохраняются без
потери 64-битных ID.

```ts
const client = new Client({
  phone: "+79990000000",
  workDir: "./data",
  sessionName: "account.db",
});
```

Не коммитьте базы сессий: они содержат токены авторизации.

## Proxy и транспорт

Мобильный `Client` использует TCP/TLS и поддерживает HTTP CONNECT, HTTPS CONNECT, SOCKS4/4a и
SOCKS5. `WebClient` использует встроенный WebSocket Bun; его `proxy` поддерживает HTTP(S)-proxy в
формате Bun.

```ts
const client = new Client({
  phone: "+79990000000",
  extraConfig: { proxy: "socks5://user:password@127.0.0.1:1080" },
});
```

## Разработка

```bash
bun install
bun run check
```

Основные команды: `lint`, `format:check`, `typecheck`, `test`, `build`, `pack:check`. Покрытие строк,
функций и statements не должно опускаться ниже 90% для загруженных тестами модулей.

## Реальный smoke-test

Файл `scripts/real-test.ts` проверяет настоящее TCP-подключение и SMS/2FA-вход. После авторизации он
выводит имя пользователя, список активных подписок типа `CHANNEL` и остаётся подключённым. Каждый
новый пост выводится с ID поста, ID и названием канала, текстом и типами вложений:

```bash
MAX_PHONE=+79990000000 bun run test:real
```

Тест ничего не отправляет и не изменяет в аккаунте; остановите его через `Ctrl+C`. Дополнительные
переменные: `MAX_PROXY`, `MAX_WORK_DIR` и `MAX_SESSION_NAME`. Сессия по умолчанию хранится в
`.data/real-test.db`; не публикуйте этот файл и не передавайте его другим людям.

## Отличия от Node.js-пакета

Выбор Bun-only даёт единый runtime и доступ к `bun:sqlite`, `Bun.connect`, `Bun.zstdDecompress`,
`Bun.file` и встроенному WebSocket. Цена этого решения — пакет нельзя исполнять в Node.js, Deno,
Cloudflare Workers и большинстве serverless-платформ без Bun; Node-специфичные тестовые инструменты и
APM-интеграции также не гарантируются. Скомпилированный `dist` всё равно имеет target `bun`.

## Статус совместимости

Базовая линия: PyMax 2.3.1, commit `8c40b71`. Детали зафиксированы в [UPSTREAM.md](./UPSTREAM.md).
Публичный API сделан идиоматичным для TypeScript: `camelCase`, `bigint`, именованные методы событий и
явные providers для интерактивной аутентификации.

Лицензия: MIT. Проект содержит самостоятельную TypeScript-реализацию протокола и сохраняет
атрибуцию исходному PyMax.
