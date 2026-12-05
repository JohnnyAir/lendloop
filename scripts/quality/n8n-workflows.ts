import { findSecretRules } from './secrets.ts';

type Json = string | number | boolean | null | readonly Json[] | JsonObject;

interface JsonObject {
  readonly [key: string]: Json;
}

type JsonEntry = Readonly<{ path: string; key: string; value: Json }>;

type WorkflowNode = Readonly<{
  name?: string;
  type?: string;
  retryOnFail?: boolean;
  parameters?: Json;
  credentials?: Readonly<Record<string, Json>>;
}>;

type Workflow = Readonly<{
  nodes?: readonly WorkflowNode[];
  pinData?: Readonly<Record<string, Json>>;
  settings?: Readonly<{ errorWorkflow?: string }>;
}>;

const SENSITIVE_KEY = /secret|token|password|passwd|api[-_]?key|authorization|signature|bearer/i;
const ERROR_TRIGGER = 'n8n-nodes-base.errorTrigger';
const HTTP_REQUEST = 'n8n-nodes-base.httpRequest';
const CREDENTIAL_REFERENCE_KEYS = new Set(['id', 'name']);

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

/** n8n expressions start with `=`; an empty string carries no secret either. */
const isLiteralValue = (value: Json): value is string =>
  typeof value === 'string' && value.trim() !== '' && !value.startsWith('=');

/** `{ name: 'Authorization', value: 'Bearer …' }` pairs used by header and query parameters. */
const isSensitivePair = (value: Json): boolean =>
  isRecord(value) &&
  typeof value.name === 'string' &&
  SENSITIVE_KEY.test(value.name) &&
  isLiteralValue(value.value ?? null);

const checkParameters = (node: WorkflowNode): readonly string[] => {
  const label = `node "${node.name ?? '?'}"`;
  const entries = walk(node.parameters ?? null);
  return [
    ...entries
      .filter(({ value }) => typeof value === 'string' && findSecretRules(value).length > 0)
      .map(({ path }) => `${label} parameters${path}: value looks like a secret`),
    ...entries
      .filter(({ key, value }) => SENSITIVE_KEY.test(key) && isLiteralValue(value))
      .map(({ path }) => `${label} parameters${path}: literal value in a sensitive field`),
    ...entries
      .filter(({ value }) => isSensitivePair(value))
      .map(({ path }) => `${label} parameters${path}: literal value for a sensitive header/field`),
  ];
};

const checkCredentials = (node: WorkflowNode): readonly string[] =>
  Object.entries(node.credentials ?? {})
    .filter(
      ([, reference]) =>
        !isRecord(reference) ||
        Object.keys(reference).some((key) => !CREDENTIAL_REFERENCE_KEYS.has(key)),
    )
    .map(
      ([type]) => `node "${node.name ?? '?'}" credentials.${type}: must only reference {id, name}`,
    );

const checkRetry = (node: WorkflowNode): readonly string[] =>
  node.type === HTTP_REQUEST && node.retryOnFail !== true
    ? [`node "${node.name ?? '?'}": HTTP Request must enable "Retry On Fail"`]
    : [];

/** Policy violations in one exported n8n workflow (see n8n-integration.md). */
export const checkWorkflow = (workflow: Workflow): readonly string[] => {
  const nodes = workflow.nodes ?? [];
  const isErrorWorkflow = nodes.some(({ type }) => type === ERROR_TRIGGER);
  return [
    ...(Object.keys(workflow.pinData ?? {}).length > 0
      ? ['pinData must be empty (exports can carry real sample data)']
      : []),
    ...(isErrorWorkflow || (workflow.settings?.errorWorkflow ?? '') !== ''
      ? []
      : ['settings.errorWorkflow must be set so failed runs are visible']),
    ...nodes.flatMap((node) => [
      ...checkParameters(node),
      ...checkCredentials(node),
      ...checkRetry(node),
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

/** Parses one exported workflow file's text, checks its basic shape, then its policy. */
export const checkWorkflowText = (text: string): readonly string[] => {
  const parsed = parseJson(text);
  if (parsed === undefined) return ['invalid JSON'];
  if (!isRecord(parsed)) return ['not a workflow object'];
  const { nodes = [] } = parsed;
  if (!Array.isArray(nodes) || !(nodes as readonly Json[]).every(isRecord)) {
    return ['nodes must be an array of objects'];
  }
  return checkWorkflow(parsed);
};
