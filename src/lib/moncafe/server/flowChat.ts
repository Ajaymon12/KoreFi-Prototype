// "Edit with chat" in the workflow builder: the owner says what to change, the model changes a working copy of the
// steps (flowTools), and the copy goes back for the owner to read and apply (builder/EditChat). Nothing here saves,
// runs or sends anything. Server only.
import { loop, type ChatTurn } from "./agent";
import { catalog, managerNames, stepEditor } from "./flowTools";
import { withKnowledge } from "./knowledge";
import type { FlowEditReply } from "../flowEdit";
import { APPROVER_KEY, type Step } from "../pieces";

const RULES = `You edit one KoreFi agent: a workflow of steps that runs for a restaurant. The person tells you what to change; you change it with the tools, then say what you changed.
- The <workflow> below is how it is right now. Earlier changes in this conversation may have been undone, so trust the workflow, not the conversation.
- Your changes are a proposal. The person sees each one and presses Apply to save it. Never say something is saved, live, published, sent or run: say "I'll" or "This would". You can't run, test, publish, turn on, rename or delete the agent.
- Change only what was asked. Keep the rest of a message or instruction word for word, with its {{…}} data and <b> tags.
- People call steps by name or by "number". Tools take the "id". If there is no step with that number or name, say so, name the last step and ask which one they mean.
- Say you'll change something only after a tool returned ok for it in this reply.
- A step reads an earlier step's data with {{id['field']}}. Use only fields listed in that step's "gives"; an AI step gives {{id['text']}}. Never make up a field. Steps that use no earlier data run one after another.
- To insert a step in the middle of a chain (A → new → B), also change B to read from the new step.
- Before removing a step that others read from, change those steps first: take its text out of their messages, with its heading, and don't put other data in its place unless asked.
- Never make up a phone number, chat, web address, person or figure. If one is needed and wasn't given, ask for it in one short question and change nothing yet.
- If no step type can do what was asked, say so plainly and offer the closest thing that can be done. Don't put in a step that only looks right. KoreFi has no step that emails someone an update: offer Telegram or WhatsApp instead.
- If the request could mean two different things, ask one short question first.
- ${APPROVER_KEY} on a sending step ("owner" or a manager's name) makes it ask that person on Telegram, with Send and Skip buttons, before each send. Use this, not a new step, when someone wants to check or approve a message before it goes out. "The manager" means a manager, never the owner; with more than one manager, ask which. To run a step only sometimes, use only_if (shown in settings as _if_value, _if_check and _if_compare).
- Reply in 1–3 short, plain sentences. No ids, setting keys, code or markdown.`;

/** One message in the builder's chat: the reply, and the steps with its changes made (null when it changed nothing). */
export async function editFlow({ name, steps, text, history, outputs = {} }: { name: string; steps: Step[]; text: string; history: ChatTurn[]; /** Step name → what it last gave. */ outputs?: Record<string, unknown> }): Promise<FlowEditReply> {
  // "The manager" is never the owner, whatever the model picks.
  const saidManager = /\bmanagers?\b/i.test(text) && !/\b(me|i|owner|myself)\b/i.test(text);
  const editor = stepEditor(steps, { managers: await managerNames(), outputs, saidManager });
  const r = await loop({
    system: await withKnowledge(`${RULES}\n\n<step_types>\n${catalog()}\n</step_types>\n\n<workflow name=${JSON.stringify(name)}>\n${JSON.stringify(editor.view(), null, 1)}\n</workflow>`, { owner: true }),
    messages: [...history.slice(-8).map((t) => ({ role: t.role, content: t.text })), { role: "user" as const, content: text }],
    tools: editor.tools,
  });
  const work = editor.steps();
  return { text: r.text, steps: JSON.stringify(work) === JSON.stringify(steps) ? null : work };
}
