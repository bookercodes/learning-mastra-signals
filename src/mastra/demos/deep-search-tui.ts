import {
  Container,
  Editor,
  type EditorTheme,
  Input,
  Key,
  matchesKey,
  ProcessTerminal,
  type SelectListTheme,
  Text,
  TUI,
  truncateToWidth,
  visibleWidth,
  wrapTextWithAnsi,
} from "@earendil-works/pi-tui";
import type { MastraDBMessage } from "@mastra/core/agent";
import { mastra } from "../index";

const agent = mastra.getAgentById("deep-search-agent");
const thread = {
  resourceId: "acme_corp",
  threadId: "1",
};

type FeedEntry =
  | { kind: "system"; text: string }
  | { kind: "pending-user"; text: string; author: string }
  | { kind: "search"; text: string }
  | { kind: "assistant"; text: string; runId: string }
  | { kind: "user"; text: string; author: string };

type ThreadChunk = {
  type: string;
  runId?: string;
  payload?: {
    text?: string;
  };
  data?: {
    query?: string;
    contents?: unknown;
    attributes?: Record<string, unknown>;
  };
};

type MessagePart = {
  type?: string;
  text?: string;
  data?: {
    query?: string;
    contents?: unknown;
    attributes?: Record<string, unknown>;
  };
};

type SessionContext = {
  terminal: ProcessTerminal;
  tui: TUI;
  username: string;
  app: DeepSearchApp;
  editor: Editor;
};

const paint = {
  bold(text: string) {
    return `\x1b[1m${text}\x1b[22m`;
  },
  dim(text: string) {
    return `\x1b[90m${text}\x1b[39m`;
  },
  cyan(text: string) {
    return `\x1b[36m${text}\x1b[39m`;
  },
  gray(text: string) {
    return `\x1b[90m${text}\x1b[39m`;
  },
  muted(text: string) {
    return `\x1b[38;5;240m${text}\x1b[39m`;
  },
  badge(label: string, background: number) {
    return `\x1b[48;5;${background}m\x1b[30m ${label} \x1b[0m`;
  },
};

const selectListTheme: SelectListTheme = {
  selectedPrefix: (text) => paint.cyan(text),
  selectedText: (text) => paint.bold(text),
  description: (text) => paint.gray(text),
  scrollInfo: (text) => paint.gray(text),
  noMatch: (text) => paint.gray(text),
};

const editorTheme: EditorTheme = {
  borderColor: (text) => paint.gray(text),
  selectList: selectListTheme,
};

class UsernameOverlay extends Container {
  constructor(private input: Input) {
    super();
    this.addChild(input);
  }

  override render(width: number): string[] {
    const innerWidth = Math.max(width - 4, 1);
    const inputLines = this.input.render(innerWidth);

    return renderPanel(
      [
        paint.bold("Join The Live Search"),
        paint.gray("No auth. Your username is attached to each message."),
        "",
        ...inputLines,
        "",
        paint.gray("Press Enter to subscribe."),
      ],
      width,
    );
  }
}

// Presentation components stay together so the controller code below can focus on Signals.
class DeepSearchApp extends Container {
  private entries: FeedEntry[] = [];
  private assistantEntries = new Map<string, FeedEntry>();

  constructor(
    private terminal: ProcessTerminal,
    private tui: TUI,
    private username: string,
    private editor: Editor,
  ) {
    super();
    this.addChild(editor);
  }

  addEntry(entry: FeedEntry) {
    this.entries.push(entry);

    if (this.entries.length > 200) {
      this.entries.splice(0, this.entries.length - 200);
    }

    this.tui.requestRender();
  }

  addSystem(text: string) {
    this.addEntry({ kind: "system", text });
  }

  addSearch(text: string) {
    this.addEntry({ kind: "search", text });
  }

  addUser(author: string, text: string) {
    this.addEntry({ kind: "user", author, text });
  }

  addPendingUser(author: string, text: string) {
    this.addEntry({ kind: "pending-user", author, text });
  }

  confirmPendingUser(author: string, text: string) {
    const pendingIndex = this.entries.findIndex(
      (entry) =>
        entry.kind === "pending-user" &&
        entry.author === author &&
        entry.text === text,
    );

    if (pendingIndex === -1) {
      return;
    }

    this.entries.splice(pendingIndex, 1);
    this.tui.requestRender();
  }

  appendAssistant(runId: string, text: string) {
    let entry = this.assistantEntries.get(runId);

    if (!entry) {
      entry = { kind: "assistant", runId, text: "" };
      this.assistantEntries.set(runId, entry);
      this.entries.push(entry);
    }

    entry.text += text;
    this.tui.requestRender();
  }

  override render(width: number): string[] {
    const header = [
      truncateToWidth(
        `${paint.badge("signals", 24)} ${paint.bold(paint.cyan("Mastra Deep Search"))} ${paint.badge(this.username.slice(0, 16), 60)}`,
        width,
      ),
      truncateToWidth(
        paint.gray("Enter sends. Shift+Enter adds a newline. Ctrl+C exits."),
        width,
      ),
      truncateToWidth(paint.muted("─".repeat(Math.max(width, 1))), width),
    ];
    const composerLines = this.editor.render(width);
    const feedHeight = Math.max(
      this.terminal.rows - header.length - composerLines.length,
      0,
    );
    const feedLines = renderFeed(this.entries, width, feedHeight);

    // Reserve the bottom rows for the live composer so the feed scrolls above it.
    return [...header, ...feedLines, ...composerLines];
  }
}

const view = {
  renderFeed(entries: FeedEntry[], width: number, feedHeight: number) {
    const lines = entries.flatMap((entry) => view.formatEntry(entry, width));
    const visibleLines = lines.slice(-feedHeight);
    const padding = Array.from(
      { length: Math.max(feedHeight - visibleLines.length, 0) },
      () => "",
    );

    return [...padding, ...visibleLines];
  },

  formatEntry(entry: FeedEntry, width: number) {
    if (entry.kind === "pending-user") {
      return view.formatPendingEntry(entry, width);
    }

    const prefix = view.getEntryPrefix(entry);
    const prefixWidth = visibleWidth(prefix);
    const bodyWidth = Math.max(width - prefixWidth - 1, 12);
    const bodyLines = wrapTextWithAnsi(view.getEntryText(entry), bodyWidth);
    const prefixPadding = " ".repeat(prefixWidth + 1);

    return bodyLines.map((line, index) =>
      truncateToWidth(
        `${index === 0 ? `${prefix} ` : prefixPadding}${line}`,
        width,
      ),
    );
  },

  formatPendingEntry(
    entry: Extract<FeedEntry, { kind: "pending-user" }>,
    width: number,
  ) {
    const prefix = view.getEntryPrefix(entry);
    const prefixWidth = visibleWidth(prefix);
    const bodyWidth = Math.max(width - prefixWidth - 1, 12);
    const textLines = wrapTextWithAnsi(entry.text, bodyWidth);
    const statusPrefix = " ".repeat(prefixWidth + 1);
    const statusText = paint.muted("waiting for current search step to finish");
    const statusLines = wrapTextWithAnsi(
      statusText,
      Math.max(width - prefixWidth - 1, 20),
    );

    return [
      ...textLines.map((line, index) =>
        truncateToWidth(
          `${index === 0 ? `${prefix} ` : statusPrefix}${line}`,
          width,
        ),
      ),
      ...statusLines.map((line) =>
        truncateToWidth(`${statusPrefix}${line}`, width),
      ),
    ];
  },

  getEntryPrefix(entry: FeedEntry) {
    if (entry.kind === "search") {
      return paint.badge("search", 55);
    }

    if (entry.kind === "assistant") {
      return paint.badge("agent", 31);
    }

    if (entry.kind === "system") {
      return paint.badge("system", 250);
    }

    return paint.badge(entry.author.slice(0, 12), 24);
  },

  getEntryText(entry: FeedEntry) {
    if (entry.kind === "assistant") {
      return paint.cyan(entry.text);
    }

    if (entry.kind === "search") {
      return paint.bold(entry.text);
    }

    if (entry.kind === "system") {
      return entry.text;
    }

    return entry.text;
  },

  renderPanel(lines: string[], width: number) {
    const innerWidth = Math.max(width - 4, 1);
    const wrapped = lines.flatMap((line) =>
      line ? wrapTextWithAnsi(line, innerWidth) : [""],
    );
    const top = `╭${"─".repeat(innerWidth + 2)}╮`;
    const bottom = `╰${"─".repeat(innerWidth + 2)}╯`;
    const body = wrapped.map(
      (line) => `│ ${view.padToWidth(line, innerWidth)} │`,
    );

    return [top, ...body, bottom];
  },

  padToWidth(text: string, width: number) {
    return `${text}${" ".repeat(Math.max(width - visibleWidth(text), 0))}`;
  },
};

function flattenSignalContents(contents: unknown) {
  if (typeof contents === "string") {
    return contents;
  }

  if (!Array.isArray(contents)) {
    return "";
  }

  return contents
    .map((part) => {
      if (!part || typeof part !== "object") {
        return "";
      }

      if ("type" in part && part.type === "text" && "text" in part) {
        return String(part.text);
      }

      return "[file]";
    })
    .join("");
}

// Signal and agent interaction helpers are grouped here so the demo flow is easy to explain.
function submitUserMessage(session: SessionContext, text: string) {
  session.editor.addToHistory(text);
  session.editor.setText("");
  session.app.addPendingUser(session.username, text);
  agent.sendMessage(
    {
      contents: text,
      attributes: { name: session.username },
    },
    thread,
  );
}

async function attachToSharedThread(session: SessionContext) {
  await ensureThreadExists();
  await hydrateHistory(session.app);
  session.app.addSystem("Subscribing to the shared deep-search thread...");
  const subscription = await agent.subscribeToThread(thread);
  session.app.addSystem("Subscribed. Send a topic to start or steer the search.");
  return subscription;
}

async function ensureThreadExists() {
  const memory = await agent.getMemory();

  if (!memory) {
    return;
  }

  const existingThread = await memory.getThreadById({
    threadId: thread.threadId,
  });

  if (existingThread) {
    return;
  }

  await memory.createThread({
    threadId: thread.threadId,
    resourceId: thread.resourceId,
    title: "Shared Deep Search",
  });
}

function handleThreadChunk(app: DeepSearchApp, rawChunk: unknown) {
  const chunk = rawChunk as ThreadChunk;

  if (chunk.type === "data-search-query" && chunk.data?.query) {
    // Search query chunks are the only live tool updates the demo needs to show.
    app.addSearch(String(chunk.data.query));
    return;
  }

  if (chunk.type === "data-user-message" && chunk.data) {
    const author =
      typeof chunk.data.attributes?.name === "string"
        ? chunk.data.attributes.name
        : "guest";
    const text = flattenSignalContents(chunk.data.contents);
    app.confirmPendingUser(author, text);
    app.addUser(author, text);
    return;
  }

  if (chunk.type === "text-delta" && chunk.runId && chunk.payload?.text) {
    app.appendAssistant(chunk.runId, chunk.payload.text);
  }
}

function renderFeed(entries: FeedEntry[], width: number, feedHeight: number) {
  return view.renderFeed(entries, width, feedHeight);
}

function formatEntry(entry: FeedEntry, width: number) {
  return view.formatEntry(entry, width);
}

function getEntryPrefix(entry: FeedEntry) {
  return view.getEntryPrefix(entry);
}

function getEntryText(entry: FeedEntry) {
  return view.getEntryText(entry);
}

function renderPanel(lines: string[], width: number) {
  return view.renderPanel(lines, width);
}

function padToWidth(text: string, width: number) {
  return view.padToWidth(text, width);
}

async function main() {
  const terminal = new ProcessTerminal();
  const tui = new TUI(terminal);
  const landing = new Text(
    `${paint.bold(paint.cyan("Mastra Deep Search"))}\n${paint.gray("Open a second terminal, join with another username, and steer the same search thread live.")}`,
    2,
    1,
  );
  const usernameInput = new Input();
  const usernameOverlay = new UsernameOverlay(usernameInput);
  const usernameOverlayHandle = tui.showOverlay(usernameOverlay, {
    width: "60%",
    minWidth: 48,
    maxHeight: 12,
    anchor: "center",
    nonCapturing: true,
  });

  let subscription: {
    unsubscribe: () => void;
    stream: AsyncIterable<unknown>;
  } | null = null;
  let started = false;
  let shuttingDown = false;

  async function shutdown(exitCode = 0) {
    if (shuttingDown) {
      return;
    }

    shuttingDown = true;
    subscription?.unsubscribe();
    tui.stop();
    await terminal.drainInput().catch(() => undefined);
    process.exit(exitCode);
  }

  tui.addChild(landing);
  tui.addInputListener((data) => {
    if (!matchesKey(data, Key.ctrl("c"))) {
      return undefined;
    }

    void shutdown();
    return { consume: true };
  });

  usernameInput.onSubmit = (value) => {
    if (started) {
      return;
    }

    started = true;
    usernameOverlayHandle.hide();
    void startSession(value.trim() || "guest").catch(async (error) => {
      console.error(error);
      await shutdown(1);
    });
  };

  tui.start();
  terminal.setTitle("Mastra Deep Search");
  tui.setFocus(usernameInput);

  async function startSession(username: string) {
    const editor = new Editor(tui, editorTheme, { paddingX: 1 });
    const app = new DeepSearchApp(terminal, tui, username, editor);
    const session: SessionContext = { terminal, tui, username, app, editor };
    tui.clear();
    tui.addChild(app);
    tui.setFocus(editor);
    subscription = await attachToSharedThread(session);

    editor.onSubmit = (text) => {
      if (!text.trim()) {
        return;
      }

      submitUserMessage(session, text);
    };

    void consumeStream(subscription, app);
  }
}

async function hydrateHistory(app: DeepSearchApp) {
  const memory = await agent.getMemory();

  if (!memory) {
    return;
  }

  const history = await memory.recall({
    threadId: thread.threadId,
    resourceId: thread.resourceId,
    perPage: false,
  });

  for (const message of history.messages) {
    addHistoryMessage(app, message);
  }
}

function addHistoryMessage(app: DeepSearchApp, message: MastraDBMessage) {
  if (message.role === "user") {
    const signalPart = message.content.parts.find((part) => part.type === "data-user-message") as MessagePart | undefined;
    const author =
      typeof signalPart?.data?.attributes?.name === "string"
        ? signalPart.data.attributes.name
        : "guest";
    const text = signalPart?.data?.contents
      ? flattenSignalContents(signalPart.data.contents)
      : flattenMessageText(message.content.parts as MessagePart[]);

    if (text) {
      app.addUser(author, text);
    }

    return;
  }

  if (message.role === "assistant") {
    const searchQueries = (message.content.parts as MessagePart[])
      .filter((part) => part.type === "data-search-query")
      .map((part) => part.data?.query)
      .filter((query): query is string => typeof query === "string");

    for (const query of searchQueries) {
      app.addSearch(query);
    }

    const text = flattenMessageText(message.content.parts as MessagePart[]);

    if (text) {
      app.appendAssistant(message.id, text);
    }
  }
}

function flattenMessageText(parts: MessagePart[]) {
  return parts
    .filter((part) => part.type === "text" && typeof part.text === "string")
    .map((part) => part.text)
    .join("")
    .trim();
}

async function consumeStream(
  subscription: { stream: AsyncIterable<unknown> },
  app: DeepSearchApp,
) {
  try {
    for await (const rawChunk of subscription.stream) {
      handleThreadChunk(app, rawChunk);
    }
  } catch (error) {
    app.addSystem(
      `Subscription error: ${error instanceof Error ? error.message : String(error)}`,
    );
  }
}

void main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
