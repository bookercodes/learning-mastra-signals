import { UnixSocketPubSub } from "@mastra/core/events";
import { Mastra } from "@mastra/core/mastra";
import { PinoLogger } from "@mastra/loggers";
import { LibSQLStore } from "@mastra/libsql";
import { DuckDBStore } from "@mastra/duckdb";
import { MastraCompositeStore } from "@mastra/core/storage";
import {
  Observability,
  // MastraStorageExporter,
  MastraPlatformExporter,
  SensitiveDataFilter,
} from "@mastra/observability";
import { deepSearchAgent } from "./agents/deep-search-agent";
import { weatherWorkflow } from "./workflows/weather-workflow";
import { weatherAgent } from "./agents/weather-agent";
import { signalDemoAgent } from "./agents/signal-demo-agent";
import {
  toolCallAppropriatenessScorer,
  completenessScorer,
  translationScorer,
} from "./scorers/weather-scorer";

export const mastra = new Mastra({
  workflows: { weatherWorkflow },
  agents: { weatherAgent, signalDemoAgent, deepSearchAgent },
  scorers: {
    toolCallAppropriatenessScorer,
    completenessScorer,
    translationScorer,
  },
  pubsub: new UnixSocketPubSub("/tmp/mastra-learning-signals.sock"),
  storage: new MastraCompositeStore({
    id: "composite-storage",
    default: new LibSQLStore({
      id: "mastra-storage",
      url: "file:./mastra.db",
    }),
    // domains: {
    //   observability: await new DuckDBStore().getStore("observability"),
    // },
  }),
  logger: new PinoLogger({
    name: "Mastra",
    level: "info",
  }),
  // observability: new Observability({
  //   configs: {
  //     default: {
  //       serviceName: "mastra",
  //       exporters: [
  //         // new MastraStorageExporter(), // Persists observability events to Mastra Storage
  //         new MastraPlatformExporter(), // Sends observability events to Mastra Platform (if MASTRA_PLATFORM_ACCESS_TOKEN is set)
  //       ],
  //       spanOutputProcessors: [
  //         new SensitiveDataFilter(), // Redacts sensitive data like passwords, tokens, keys
  //       ],
  //     },
  //   },
  // }),
});
