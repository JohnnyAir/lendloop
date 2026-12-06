import { findSecretRules, hasHighEntropyLiteral, hasSecretText } from './secrets.ts';

type Json = string | number | boolean | null | readonly Json[] | JsonObject;

interface JsonObject {
  readonly [key: string]: Json;
}

type JsonEntry = Readonly<{ path: string; key: string; value: Json }>;

export type WorkflowNode = Readonly<{
  name?: string;
  type?: string;
  retryOnFail?: boolean;
  continueOnFail?: boolean;
  onError?: string;
  parameters?: Json;
  credentials?: Readonly<Record<string, Json>>;
}>;

type Connection = Readonly<{ node?: string }>;

type Workflow = Readonly<{
  nodes?: readonly WorkflowNode[];
  connections?: Readonly<
    Record<string, Readonly<{ main?: readonly (readonly Connection[] | null)[] }>>
  >;
  pinData?: Readonly<Record<string, Json>>;
  settings?: Readonly<{ errorWorkflow?: string }>;
}>;

const SENSITIVE_KEY = /secret|token|password|passwd|api[-_]?key|authorization|signature|bearer/i;
const ERROR_TRIGGER = 'n8n-nodes-base.errorTrigger';
const HTTP_REQUEST = 'n8n-nodes-base.httpRequest';
const CREDENTIAL_REFERENCE_KEYS = new Set(['id', 'name']);
const CODE_KEYS = new Set(['jsCode', 'pythonCode', 'functionCode']);

const isRecord = (value: Json): value is JsonObject =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

/** Every key/value pair in a JSON tree, depth first, with a readable path. */
const walk = (value: Json, path = ''): readonly JsonEntry[] => {
  if (Array.isArray(value)) {
    return (value as readonly Json[]).flatMap((item, index) => {
      const itemPath = `${path}[${String(index)}]`;
      return [{ path: itemPath, key: String(index), value: item }, ...walk(item, itemPath)];
    });
  }
  if (isRecord(value)) {
    return Object.entries(value).flatMap(([key, child]) => [
      { path: `${path}.${key}`, key, value: child },
      ...walk(child, `${path}.${key}`),
    ]);
  }
  return [];
};

const labelNode = ({ name = '?' }: WorkflowNode): string => `node "${name}"`;

/**
 * The fixed text of an n8n expression (a value starting with `=`). Only the `{{ … }}`
 * parts are evaluated: `=Bearer 9f8e…` still embeds a literal secret.
 */
const toExpressionText = (value: string): string =>
  value
    .slice(1)
    .replace(/\{\{[\s\S]*?\}\}/g, ' ')
    .trim();

/**
 * A sensitive field must come from a credential or expression. A plain literal is always
 * rejected; an expression is rejected when its fixed text, or a quoted string inside its
 * `{{ … }}` code (`={{ "Bearer 9f8e…" }}`), carries a secret.
 */
const isHardcoded = (value: Json): boolean =>
  typeof value === 'string' &&
  (value.startsWith('=')
    ? hasSecretText(toExpressionText(value)) || hasHighEntropyLiteral(value)
    : value.trim() !== '');

/** `{ name: 'Authorization', value: 'Bearer …' }` pairs used by header and query parameters. */
const isSensitivePair = (value: Json): boolean =>
  isRecord(value) &&
  typeof value.name === 'string' &&
  SENSITIVE_KEY.test(value.name) &&
  isHardcoded(value.value ?? null);

const checkParameters = (node: WorkflowNode): readonly string[] => {
  const label = labelNode(node);
  const entries = walk(node.parameters ?? null);
  return [
    ...entries
      .filter(({ value }) => typeof value === 'string' && findSecretRules(value).length > 0)
      .map(({ path }) => `${label} parameters${path}: value looks like a secret`),
    ...entries
      .filter(({ key, value }) => SENSITIVE_KEY.test(key) && isHardcoded(value))
      .map(({ path }) => `${label} parameters${path}: literal value in a sensitive field`),
    ...entries
      .filter(({ value }) => isSensitivePair(value))
      .map(({ path }) => `${label} parameters${path}: literal value for a sensitive header/field`),
    ...entries
      .filter(
        ({ key, value }) =>
          CODE_KEYS.has(key) && typeof value === 'string' && hasHighEntropyLiteral(value),
      )
      .map(({ path }) => `${label} parameters${path}: code contains a secret-like literal`),
  ];
};

const checkCredentials = (node: WorkflowNode): readonly string[] =>
  Object.entries(node.credentials ?? {})
    .filter(
      ([, reference]) =>
        !isRecord(reference) ||
        Object.keys(reference).some((key) => !CREDENTIAL_REFERENCE_KEYS.has(key)),
    )
    .map(([type]) => `${labelNode(node)} credentials.${type}: must only reference {id, name}`);

const checkRetry = (node: WorkflowNode): readonly string[] =>
  node.type === HTTP_REQUEST && node.retryOnFail !== true
    ? [`${labelNode(node)}: HTTP Request must enable "Retry On Fail"`]
    : [];

const isErrorWorkflow = (workflow: Workflow): boolean =>
  (workflow.nodes ?? []).some(({ type }) => type === ERROR_TRIGGER);

/**
 * In the error workflow only, a single-output node may send failures down its error output
 * (output 1) when that output leads to nodes that exist: the operator alert uses it so the
 * failure is still recorded in Convex when the alert cannot be sent.
 */
const hasWiredErrorOutput = (workflow: Workflow, node: WorkflowNode): boolean => {
  const targets =
    node.name === undefined ? [] : (workflow.connections?.[node.name]?.main?.[1] ?? []);
  const names = new Set((workflow.nodes ?? []).map(({ name }) => name));
  return (
    isErrorWorkflow(workflow) &&
    node.onError === 'continueErrorOutput' &&
    targets.length > 0 &&
    targets.every(({ node: target }) => names.has(target))
  );
};

/**
 * `continueOnFail` and `onError` swallow failures before the error workflow sees them, except
 * for a connected error output inside the error workflow itself.
 */
const checkFailureHandling = (workflow: Workflow, node: WorkflowNode): readonly string[] =>
  node.continueOnFail === true ||
  (node.onError !== undefined &&
    node.onError !== 'stopWorkflow' &&
    !hasWiredErrorOutput(workflow, node))
    ? [`${labelNode(node)}: failures must stop the workflow so the error workflow runs`]
    : [];

/** Policy violations in one exported n8n workflow (see n8n-integration.md). */
export const checkWorkflow = (workflow: Workflow): readonly string[] => {
  const nodes = workflow.nodes ?? [];
  return [
    ...(Object.keys(workflow.pinData ?? {}).length > 0
      ? ['pinData must be empty (exports can carry real sample data)']
      : []),
    ...(isErrorWorkflow(workflow) || (workflow.settings?.errorWorkflow ?? '') !== ''
      ? []
      : ['settings.errorWorkflow must be set so failed runs are visible']),
    ...nodes.flatMap((node) => [
      ...checkParameters(node),
      ...checkCredentials(node),
      ...checkRetry(node),
      ...checkFailureHandling(workflow, node),
    ]),
  ];
};

const parseJson = (text: string): Json | undefined => {
  try {
    return JSON.parse(text) as Json;
  } catch {
    return undefined;
  }
};

const isOptional =
  (guard: (value: Json) => boolean) =>
  (value: Json | undefined): boolean =>
    value === undefined || guard(value);

const isOptionalRecord = isOptional(isRecord);
const isOptionalString = isOptional((value) => typeof value === 'string');
const isOptionalBoolean = isOptional((value) => typeof value === 'boolean');

const isWorkflowNode = (value: Json): boolean =>
  isRecord(value) &&
  isOptionalString(value.name) &&
  isOptionalString(value.type) &&
  isOptionalString(value.onError) &&
  isOptionalBoolean(value.retryOnFail) &&
  isOptionalBoolean(value.continueOnFail) &&
  isOptionalRecord(value.credentials);

/** Shape errors that would make the policy checks unreliable. */
const findShapeErrors = (workflow: JsonObject): readonly string[] => {
  const { nodes = [], settings, pinData } = workflow;
  return [
    ...(Array.isArray(nodes) && (nodes as readonly Json[]).every(isWorkflowNode)
      ? []
      : ['nodes must be an array of node objects']),
    ...(isOptionalRecord(settings) &&
    isOptionalString((settings as JsonObject | undefined)?.errorWorkflow)
      ? []
      : ['settings must be an object with a string errorWorkflow']),
    ...(isOptionalRecord(pinData) ? [] : ['pinData must be an object']),
  ];
};

/**
 * Parses one exported workflow file (one workflow per file: `n8n export:workflow --separate`),
 * checks its shape, then its policy.
 */
export const checkWorkflowText = (text: string): readonly string[] => {
  const parsed = parseJson(text);
  if (parsed === undefined) return ['invalid JSON'];
  if (!isRecord(parsed)) return ['not a workflow object (export with --separate)'];
  const shapeErrors = findShapeErrors(parsed);
  return shapeErrors.length > 0 ? shapeErrors : checkWorkflow(parsed);
};
