'use strict';
// The questions, the controls and the rules that connect them. This file is meant to be read by people who don't code:
// each rule says which answer triggers it, which controls it adds, and why.

// Every agent's owner answers the same five questions.
const QUESTIONS = {
  exposure: { ask: 'Who sees or talks to it?', answers: ['staff', 'customers', 'public'] },
  personalData: { ask: 'Does it handle personal data?', answers: ['no', 'yes', 'sensitive'] },
  aboutPeople: { ask: 'Does it affect decisions about people?', answers: ['no', 'supports', 'decides'] },
  acts: { ask: 'What can it do without a person?', answers: ['read', 'draft', 'change'] },
  publishes: { ask: 'Does it publish content outside the company?', answers: ['no', 'yes'] },
};

// Each control names the evidence that shows it is really in place, and where the idea comes from. Articles 12 and 14 of
// the EU AI Act apply to high-risk systems. Here they are good practice for any agent that acts or helps decide.
const CONTROLS = {
  'data-removed': { name: 'Personal data removed before the model call', evidence: 'The masking step and a test of it', source: 'GDPR, Article 5 (data minimisation)' },
  'data-check': { name: 'Data protection check done', evidence: 'The screening note, signed by the privacy contact', source: 'GDPR, Article 35 (impact assessment)' },
  'say-its-ai': { name: 'People are told they are talking to AI', evidence: 'A screenshot of the notice', source: 'EU AI Act, Article 50 (transparency)' },
  'content-check': { name: 'Published content is checked and marked', evidence: 'The checking step and an example', source: 'EU AI Act, Article 50 (transparency)' },
  'person-decides': { name: 'A person makes the final decision', evidence: 'The approval step in the process', source: 'EU AI Act, Article 14 (human oversight)' },
  'person-classifies': { name: 'A person has set the EU AI Act risk class', evidence: 'The class, who set it and when', source: 'EU AI Act, Article 6 and Annex III' },
  'limited-access': { name: 'Its account can change only what the job needs', evidence: 'The permission list of its account', source: 'ISO/IEC 27001, Annex A 5.15 (access control)' },
  'action-log': { name: 'Every change it makes is logged', evidence: 'A sample of the log', source: 'EU AI Act, Article 12 (record-keeping)' },
  'stop-switch': { name: 'Someone can stop it, and knows how', evidence: 'The name and the steps', source: 'EU AI Act, Article 14 (human oversight)' },
};

// If the answer to `question` is one of `is`, the agent needs the controls in `needs`.
const RULES = [
  { id: 'R1', question: 'personalData', is: ['yes', 'sensitive'], needs: ['data-removed', 'data-check'], because: 'Personal data should not reach a model that does not need it.' },
  { id: 'R2', question: 'exposure', is: ['customers', 'public'], needs: ['say-its-ai'], because: 'People have a right to know when they talk to a machine.' },
  { id: 'R3', question: 'aboutPeople', is: ['supports', 'decides'], needs: ['person-classifies', 'person-decides'], because: 'Hiring, credit and similar uses can be high-risk, and only a person should say so.' },
  { id: 'R4', question: 'acts', is: ['change'], needs: ['limited-access', 'action-log', 'stop-switch'], because: 'An agent that changes things needs limits, a trail and an off switch.' },
  { id: 'R5', question: 'publishes', is: ['yes'], needs: ['content-check'], because: 'Nobody reviews a wrong answer after it is public.' },
];

module.exports = { QUESTIONS, CONTROLS, RULES };
