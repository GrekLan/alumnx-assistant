/** Tests the key, the embeddings and the jobs portal. The output holds no secrets, so it is safe to share. */
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { config } from "../lib/config";
import { embed, generate } from "../lib/gemini";
import { addDetails, parseJobs, buildArguments } from "../lib/jobs";

let failed = false;
async function step(name: string, run: () => Promise<string>) {
  try { console.log(`OK    ${name}: ${await run()}`); }
  catch (error: any) {
    failed = true;
    let message = String(error?.message ?? error);
    for (const secret of [process.env.GEMINI_FDE_TALENT_HUNT_KEY, process.env.ALUMNX_MCP_URL]) if (secret) message = message.replaceAll(secret, "[secret]");
    console.log(`FAIL  ${name}: ${message.slice(0, 400)}`);
  }
}

await step("Gemini model and tool calling", async () => {
  const response = await generate({ stage: "agent", system: "Use the tool to answer.", contents: [{ role: "user", parts: [{ text: "What is the weather in Pune?" }] }],
    tools: [{ name: "get_weather", description: "Weather for a city", parametersJsonSchema: { type: "object", properties: { city: { type: "string" } }, required: ["city"] } }] });
  const call = response.functionCalls?.[0];
  if (!call) throw new Error("The model replied but did not call the tool.");
  return `${config.model} called ${call.name}(${JSON.stringify(call.args)}), ${response.usageMetadata?.promptTokenCount} tokens in`;
});

await step("Embeddings", async () => `${(await embed(["first", "second"], "document")).length} vectors of ${config.embeddingDims}`);

await step("Jobs portal", async () => {
  const url = config.mcpUrl;
  const client = new Client({ name: "alumnx-assistant-check", version: "1.0.0" });
  await client.connect(new StreamableHTTPClientTransport(new URL(url)));
  const hide = (text: string) => text.replaceAll(url, "[portal]").replaceAll(new URL(url).pathname, "[path]");
  const { tools } = await client.listTools();
  for (const tool of tools.filter((t) => t.name.startsWith("search_jobs"))) console.log(`      ${tool.name} input: ${hide(JSON.stringify(tool.inputSchema))}`);
  const keyword = tools.find((t) => t.name === "search_jobs_by_keyword");
  if (!keyword) throw new Error("search_jobs_by_keyword is missing");
  const result: any = await client.callTool({ name: keyword.name, arguments: buildArguments(keyword.inputSchema, "AI Engineer") });
  console.log(`      sample reply: ${hide(JSON.stringify(result)).slice(0, 1500)}`);
  const jobs = parseJobs(result);
  await client.close();
  if (!jobs.length) throw new Error("The portal answered, but no jobs could be read from it. Share the sample above.");
  const detailed = await addDetails(jobs.slice(0, 5));
  const full = detailed.filter((job) => job.company && job.description).length;
  console.log(`      job pages with company and description: ${full} of ${detailed.length}`);
  if (!full) console.log("      Job pages could not be read, so ranking would use titles only. Please share this line.");
  jobs[0] = detailed[0];
  return `${jobs.length} jobs read. First: ${jobs[0].title} at ${jobs[0].company || "?"} (${jobs[0].location || "?"}), min years: ${jobs[0].minYears ?? "?"}`;
});

process.exit(failed ? 1 : 0);
