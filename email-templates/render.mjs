// A small, dependency-free template renderer for email templates.
//
//   {{name}}             value, HTML-escaped (in .html templates)
//   {{{name}}}           value inserted as-is (trusted HTML only)
//   {{a.b}}              dotted paths
//   {{#if name}}…{{else}}…{{/if}}
//   {{#each rows}}…{{/each}}   inside, {{field}} reads the row, {{this}} the row itself,
//                              and outer variables stay readable
//
// Unknown variables render as empty strings; checkTemplate() reports them.

const TOKEN = /\{\{\{\s*([\w.]+)\s*\}\}\}|\{\{\s*(#if|#each|\/if|\/each|else)?\s*([\w.]*)\s*\}\}/g;

export function escapeHtml(value) {
  return String(value).replace(/[&<>"']/g, (character) => `&#${character.charCodeAt(0)};`);
}

/** Parses a template into a tree of text, variables and sections. */
export function parseTemplate(source) {
  const root = { type: "root", children: [] };
  // Each open section, with the list new nodes currently go into
  // (an if's children, or its otherwise branch after {{else}}).
  const stack = [{ node: root, target: root.children }];
  let last = 0;
  for (const match of source.matchAll(TOKEN)) {
    const [whole, raw, keyword, name] = match;
    const frame = stack.at(-1);
    if (match.index > last) frame.target.push({ type: "text", value: source.slice(last, match.index) });
    last = match.index + whole.length;
    if (raw) frame.target.push({ type: "var", name: raw, raw: true });
    else if (!keyword) frame.target.push({ type: "var", name, raw: false });
    else if (keyword === "#if" || keyword === "#each") {
      if (!name) throw new Error(`{{${keyword}}} needs a variable name.`);
      const node = { type: keyword.slice(1), name, children: [], otherwise: null };
      frame.target.push(node);
      stack.push({ node, target: node.children });
    } else if (keyword === "else") {
      if (frame.node.type !== "if" || frame.node.otherwise) throw new Error("{{else}} must be inside {{#if}}, once.");
      frame.node.otherwise = [];
      frame.target = frame.node.otherwise;
    } else {
      const expected = keyword === "/if" ? "if" : "each";
      if (frame.node.type !== expected) throw new Error(`Unexpected {{${keyword}}}; an earlier section is not closed.`);
      stack.pop();
    }
  }
  if (stack.length > 1) {
    const open = stack.at(-1).node;
    throw new Error(`{{#${open.type} ${open.name}}} is not closed.`);
  }
  if (last < source.length) root.children.push({ type: "text", value: source.slice(last) });
  return root;
}

function lookup(scopes, path) {
  if (path === "this") return scopes[0];
  const parts = path.split(".");
  for (const scope of scopes) {
    if (scope !== null && typeof scope === "object" && parts[0] in scope) {
      return parts.reduce((value, key) => (value == null ? undefined : value[key]), scope);
    }
  }
  return undefined;
}

const truthy = (value) => (Array.isArray(value) ? value.length > 0 : Boolean(value));

function renderNodes(nodes, scopes, html) {
  let output = "";
  for (const node of nodes) {
    if (node.type === "text") output += node.value;
    else if (node.type === "var") {
      const value = lookup(scopes, node.name);
      const text = value === undefined || value === null ? "" : String(value);
      output += html && !node.raw ? escapeHtml(text) : text;
    } else if (node.type === "if") {
      output += renderNodes(truthy(lookup(scopes, node.name)) ? node.children : node.otherwise ?? [], scopes, html);
    } else if (node.type === "each") {
      const list = lookup(scopes, node.name);
      if (Array.isArray(list)) for (const item of list) output += renderNodes(node.children, [item, ...scopes], html);
    }
  }
  return output;
}

export function renderTemplate(source, variables, { html = false } = {}) {
  return renderNodes(parseTemplate(source).children, [variables], html);
}

/** Every variable a template reads at its top level (not inside {{#each}}). */
export function templateVariables(source) {
  const names = new Set();
  const walk = (nodes, insideEach) => {
    for (const node of nodes) {
      if ((node.type === "var" || node.type === "if" || node.type === "each") && !insideEach && node.name !== "this") {
        names.add(node.name.split(".")[0]);
      }
      if (node.children) walk(node.children, insideEach || node.type === "each");
      if (node.otherwise) walk(node.otherwise, insideEach);
    }
  };
  walk(parseTemplate(source).children, false);
  return [...names];
}
