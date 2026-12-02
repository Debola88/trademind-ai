// Renders an email template (from email-templates/ at the repo root) into the
// subject, HTML and plain-text parts of one email. Used by the sender and by
// the admin preview page.

import { LAYOUT, TEMPLATES } from "@trademind/email-templates";
import { renderTemplate } from "@trademind/email-templates/render";

export class TemplateError extends Error {
  constructor(message) {
    super(message);
    this.name = "TemplateError";
  }
}

export const TEMPLATE_IDS = Object.freeze(Object.keys(TEMPLATES));

export function getTemplate(id) {
  return TEMPLATES[id] ?? null;
}

/** The sample variables a template declares, for previews and test sends. */
export function sampleVariables(id) {
  const template = TEMPLATES[id];
  if (!template) throw new TemplateError(`No email template "${id}".`);
  return Object.fromEntries(Object.entries(template.meta.variables).map(([name, spec]) => [name, spec.sample]));
}

/**
 * @param {string} id
 * @param {Record<string, unknown>} variables  the template's own variables
 * @param {{ brandName: string, siteUrl: string, recipientEmail: string, preferencesUrl: string, unsubscribeUrl: string | null, year?: number }} globals
 */
export function renderEmail(id, variables, globals) {
  const template = TEMPLATES[id];
  if (!template) throw new TemplateError(`No email template "${id}".`);
  const missing = Object.entries(template.meta.variables)
    .filter(([name, spec]) => spec.required && (variables[name] === undefined || variables[name] === null || variables[name] === ""))
    .map(([name]) => name);
  if (missing.length > 0) throw new TemplateError(`Email "${id}" is missing ${missing.join(", ")}.`);

  // Transactional emails never carry an unsubscribe link; everything else must.
  const transactional = template.meta.category === "transactional";
  if (!transactional && !globals.unsubscribeUrl) throw new TemplateError(`Email "${id}" needs an unsubscribe link.`);
  const scope = {
    year: new Date().getFullYear(),
    ...globals,
    unsubscribeUrl: transactional ? null : globals.unsubscribeUrl,
    ...variables,
  };
  const subject = renderTemplate(template.subject, scope).trim();
  const preheader = renderTemplate(template.meta.preheader ?? "", scope).trim();
  // meta.json "label" names the kind of email in the frame's header ("Trade approval").
  const withMeta = { ...scope, subject, preheader, label: template.meta.label ?? "" };
  const bodyHtml = renderTemplate(template.html, withMeta, { html: true });
  const bodyText = renderTemplate(template.text, withMeta);
  const useLayout = template.meta.layout !== false;
  return {
    category: template.meta.category,
    subject,
    preheader,
    html: useLayout ? renderTemplate(LAYOUT.html, { ...withMeta, content: bodyHtml }, { html: true }) : bodyHtml,
    text: (useLayout ? renderTemplate(LAYOUT.text, { ...withMeta, content: bodyText }) : bodyText).replace(/\n{3,}/g, "\n\n").trim() + "\n",
  };
}
