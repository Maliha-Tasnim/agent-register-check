# agent-register-check

A small tool that reads a register of AI agents, works out which controls each one needs, and says what is missing and who should fix it. It runs from the command line or as an n8n workflow that posts one Slack message every Monday.

![Tests](https://github.com/Maliha-Tasnim/agent-register-check/actions/workflows/test.yml/badge.svg)

I built it because a list of agents goes out of date the day after someone writes it. The four go-live questions (who owns it, what data it sees, what it may change, how it was tested) come from the checklist I use at work before an automation goes live. All the records here are made up.

## What it answers

- Which live agents are missing something right now?
- What stops a new agent from going live?
- Whose review is late?
- Who should I talk to about it?

For the six made-up agents, the Monday message looks like this:

```
4 of 6 agents need something this week.

*Live, with something missing*
- website-chat (Customer service manager): no evidence for "People are told they are talking to AI"

*Not ready to go live*
- cv-ranking (AI governance lead): no owner; no evidence for 4 controls; not tested on past cases
- invoice-match (Finance manager): no evidence for "Someone can stop it, and knows how"; only the model was tested, not the whole agent

*Review is late*
- ticket-labels (Support lead): review 30 days late
```

## How it works

```mermaid
flowchart LR
  A[Every Monday] --> B[Load the register] --> C[Check every agent] --> D[Slack: what is missing, and who fixes it]
  E[New agent request] --> F[Claude drafts five answers] --> G[Same rules, same check] --> H[A person decides]
```

One record looks like this:

```json
{
  "id": "invoice-match",
  "job": "Matches supplier invoices to orders and books them",
  "owner": "Finance manager",
  "status": "trial",
  "answers": { "exposure": "staff", "personalData": "no", "aboutPeople": "no", "acts": "change", "publishes": "no" },
  "evidence": { "limited-access": "Its account can book invoices under 1,000 euros", "action-log": "Booking log" },
  "tested": { "what": "model only", "pastCases": 50, "right": 47 },
  "lastReview": ""
}
```

A status is `proposed`, `trial`, `live` or `retired`. Retired agents are left out of the check.

## The rules

Each agent's owner answers five short questions. The answers decide the controls, so a simple agent gets little work and a risky one gets more.

| If the owner answers | The agent needs | Where the idea comes from |
|---|---|---|
| It handles personal data | Personal data removed before the model call; a data protection check | GDPR, Articles 5 and 35 |
| Customers or the public talk to it | People are told they are talking to AI | EU AI Act, Article 50 |
| It helps decide about people, or decides | A person sets the EU AI Act risk class; a person makes the final decision | EU AI Act, Articles 6 and 14, Annex III |
| It changes things without a person | Limited access; a log of every change; someone who can stop it | ISO/IEC 27001, Annex A 5.15; EU AI Act, Articles 12 and 14 |
| It publishes content outside the company | Content is checked and marked | EU AI Act, Article 50 |

Articles 12 and 14 apply to high-risk systems. I use them as good practice for any agent that acts or helps decide. This is not legal advice.

The rules live in `src/rules.js`, written so that people who don't code can read and discuss them.

## Design choices

- **A person sets the EU AI Act class.** The tool only asks whether someone has done it. Its own "attention" level decides how often to review, nothing else.
- **AI drafts, a person decides.** When someone asks for a new agent in their own words, Claude fills in the five answers. It can't name an owner, add evidence or approve anything. If the request doesn't say something, the answer is "ask".
- **Testing the model isn't enough.** I learned this from an agent of mine that raised too many false alarms. The model was tested on past cases, but the alert level wasn't. So go-live asks for a test of the whole agent.
- **Nothing passes silently.** An open question blocks go-live. A review date with a typo counts as no review. A status the tool doesn't know is checked like a live agent.
- **No AI in the weekly check.** The same answers always give the same result, so an auditor can follow it.
- **A control counts only with evidence.** Saying "yes, we do that" isn't enough.
- **Every line has a name on it.** Agents without an owner go to the governance lead.

## Run it

Needs Node.js 20 or newer. There is nothing to install.

```bash
npm run check        # checks the made-up register
npm test             # 36 tests
npm run check -- my-agents.json 2027-03-01   # your own file and date
```

### In n8n

1. Create an empty workflow, open the menu at the top right and choose **Import from File**.
2. Pick `n8n/agent-register-check.workflow.json`.
3. Press **Execute workflow** on either trigger. The Slack and Claude steps have pinned demo answers, so it runs without any account.

To use it for real, replace **Load the register** with a call to the system that holds your register, set `demoDate` to `null` in `src/config.js`, run `npm run build`, import it again, add the three credentials and unpin the demo answers.

## Files

- `src/rules.js`: the questions, controls and rules
- `src/check.js`: which controls are needed, what is missing, go-live and review dates
- `src/draft.js`: the AI step for new requests
- `src/message.js`: the Slack messages
- `n8n/`: the workflow, built from `src/`
- `data/`: made-up agents and one made-up request
- `test/`: 36 tests, including the n8n nodes exactly as built

## What a real version would add

- Agents read from the platforms where they run, not typed by hand
- Emails and phone numbers are removed before the AI call today. Names in free text are not, so a real version needs that too.
- Links to the evidence itself, with a check that they still open
- A log of who changed which answer, and when
