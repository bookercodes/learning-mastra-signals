import { mastra } from "../index";

const thread = {
  resourceId: "user_123",
  threadId: "thread_456",
};

const messages = ["What is my name?", "What is 10+10?"];

async function main() {
  const agent = mastra.getAgentById("signal-demo-agent");
  const subscription = await agent.subscribeToThread(thread);
  const [firstMessage, ...queuedMessages] = messages;

  if (!firstMessage) {
    throw new Error("At least one message is required.");
  }

  const pendingRuns = new Set<string>();
  const assistantRuns = new Set<string>();
  let didQueueFollowUps = false;

  console.log(`User: ${firstMessage}`);
  const firstRun = agent.sendMessage(firstMessage, thread);
  pendingRuns.add(firstRun.runId);

  try {
    for await (const chunk of subscription.stream) {
      if (!chunk.runId || !pendingRuns.has(chunk.runId)) {
        continue;
      }

      if (!didQueueFollowUps && chunk.type === "start" && chunk.runId === firstRun.runId) {
        didQueueFollowUps = true;

        for (const queuedMessage of queuedMessages) {
          console.log(`User: ${queuedMessage}`);
          const queuedRun = agent.queueMessage(queuedMessage, thread);
          pendingRuns.add(queuedRun.runId);
        }
      }

      if (chunk.type === "text-delta") {
        if (!assistantRuns.has(chunk.runId)) {
          process.stdout.write("Assistant: ");
          assistantRuns.add(chunk.runId);
        }

        process.stdout.write(chunk.payload.text);
        continue;
      }

      if (chunk.type === "finish") {
        if (assistantRuns.has(chunk.runId)) {
          process.stdout.write("\n");
          assistantRuns.delete(chunk.runId);
        }

        pendingRuns.delete(chunk.runId);

        if (pendingRuns.size === 0) {
          subscription.unsubscribe();
          break;
        }
      }
    }
  } finally {
    if (assistantRuns.size > 0) {
      process.stdout.write("\n");
    }

    subscription.unsubscribe();
  }
}

void main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
