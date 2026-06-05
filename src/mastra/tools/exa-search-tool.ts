import { createTool } from '@mastra/core/tools';
import Exa from 'exa-js';
import { z } from 'zod';

const exa = new Exa(process.env.EXA_API_KEY);

export const exaSearchTool = createTool({
  id: 'exa-search',
  description: 'Search the web with Exa for one query and return compact results with extracted links.',
  inputSchema: z.object({
    query: z.string().describe('The next web search query to run.'),
  }),
  outputSchema: z.object({
    query: z.string(),
    links: z.array(z.string()),
    results: z.array(
      z.object({
        title: z.string(),
        url: z.string(),
        publishedDate: z.string().optional(),
        summary: z.string().optional(),
        highlights: z.array(z.string()),
        links: z.array(z.string()),
      }),
    ),
  }),
  execute: async ({ query }, context) => {
    // Stream the exact query so every subscribed TUI can render the live search path.
    await context?.writer?.custom({
      type: 'data-search-query',
      data: { query },
    });

    const response = await exa.search(query, {
      type: 'auto',
      numResults: 5,
      contents: {
        text: { maxCharacters: 1200 },
        highlights: { maxCharacters: 500 },
        summary: true,
        extras: { links: 8 },
      },
    });

    const results = response.results.map((result) => ({
      title: result.title ?? result.url,
      url: result.url,
      publishedDate: result.publishedDate,
      summary: result.summary,
      highlights: result.highlights ?? [],
      links: result.extras?.links ?? [],
    }));

    return {
      query,
      links: [...new Set(results.flatMap((result) => result.links))].slice(0, 20),
      results,
    };
  },
});
