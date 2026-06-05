import { Agent } from "@mastra/core/agent";
import { Memory } from "@mastra/memory";

export const signalDemoAgent = new Agent({
  id: "signal-demo-agent",
  name: "Signal Demo Agent",
  instructions: `You are a tiny demo agent for Mastra thread signals.

When a notification signal arrives, reply with exactly one short sentence that acknowledges the notification and restates it in plain language. Do not ask follow-up questions.`,
  model: "openai/gpt-5-mini",
  memory: new Memory(),
});
