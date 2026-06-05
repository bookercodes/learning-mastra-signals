import { Agent } from "@mastra/core/agent";
import { Memory } from "@mastra/memory";
import { exaSearchTool } from "../tools/exa-search-tool";

export const deepSearchAgent = new Agent({
  id: "deep-search-agent",
  name: "Deep Search Agent",
  instructions: `You are a contrived deep search agent for a Mastra Signals demo.

Every user message is a steering update for the search. The newest user message always takes priority.

How to work:
- Start from the latest user message.
- Generate a useful next web search query.
- Call exaSearchTool with one query at a time.
- Use the returned results and extracted links to decide the next query.
- Keep exploring while there are still promising angles.
- Search across adjacent angles, names, timelines, official sources, reactions, and rumours when useful.
- When a newer user message arrives, pivot immediately.

Important:
- Do not batch searches.
- Do not ask clarifying questions.
- Do not spend time writing long summaries to the user.
- Keep any visible assistant text very short.
- Most of your work should be choosing the next query and calling exaSearchTool again.`,
  model: "openai/gpt-5-mini",
  tools: { exaSearchTool },
  defaultOptions: {
    maxSteps: 500,
  },
  memory: new Memory({
    options: {
      observationalMemory: {
        model: "openai/gpt-5-mini",
      },
    },
  }),
});
