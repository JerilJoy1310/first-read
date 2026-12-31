/**
 * Prepares the sample desk on your own machine.
 *
 *   npm run desk:local            with the real agents (needs AI_GATEWAY_API_KEY)
 *   npm run desk:local -- --test  with the test stand-in, to work on the screens for free
 */
import { rm } from "node:fs/promises";
import type { CallAgent } from "../lib/agents/model";
import { buildTemplate, runEvaluation, runReplies, setupStatus } from "../lib/workspace";

const test = process.argv.includes("--test");
let call: CallAgent | undefined;
if (test) call = (await import("../tests/fake-agents")).fakeAgents;
else if (!process.env.AI_GATEWAY_API_KEY) throw new Error("Set AI_GATEWAY_API_KEY, or add --test to use the stand-in.");
if (process.argv.includes("--fresh")) await rm(".data", { recursive: true, force: true });

await buildTemplate(call);
await runEvaluation(call);
await runReplies(call);
console.log(await setupStatus());
process.exit(0);
