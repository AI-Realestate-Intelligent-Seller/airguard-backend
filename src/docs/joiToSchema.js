/**
 * Joi → OpenAPI 3 schema, from Joi's own describe() output, so the docs show exactly
 * what the validation middleware enforces (types, required, enums, limits, defaults).
 */
const ruleArgs = (desc, name) => desc.rules?.find((r) => r.name === name)?.args;

const convert = (desc) => {
  if (!desc) return {};
  const flags = desc.flags || {};
  const allow = desc.allow || [];
  let schema = {};

  switch (desc.type) {
    case 'string': {
      schema.type = 'string';
      const min = ruleArgs(desc, 'min');
      const max = ruleArgs(desc, 'max');
      const len = ruleArgs(desc, 'length');
      if (min) schema.minLength = min.limit;
      if (max) schema.maxLength = max.limit;
      if (len) {
        schema.minLength = len.limit;
        schema.maxLength = len.limit;
      }
      if (desc.rules?.some((r) => r.name === 'email')) schema.format = 'email';
      if (desc.rules?.some((r) => r.name === 'guid')) schema.format = 'uuid';
      if (desc.rules?.some((r) => r.name === 'uri')) schema.format = 'uri';
      const pattern = ruleArgs(desc, 'pattern');
      if (pattern?.regex) schema.pattern = String(pattern.regex).replace(/^\/|\/[gimsuy]*$/g, '');
      break;
    }
    case 'number': {
      schema.type = desc.rules?.some((r) => r.name === 'integer') ? 'integer' : 'number';
      const min = ruleArgs(desc, 'min');
      const max = ruleArgs(desc, 'max');
      if (min) schema.minimum = min.limit;
      if (max) schema.maximum = max.limit;
      break;
    }
    case 'boolean':
      schema.type = 'boolean';
      break;
    case 'date':
      schema = { type: 'string', format: 'date-time' };
      break;
    case 'array':
      schema = { type: 'array', items: convert(desc.items?.[0]) };
      if (ruleArgs(desc, 'min')) schema.minItems = ruleArgs(desc, 'min').limit;
      if (ruleArgs(desc, 'max')) schema.maxItems = ruleArgs(desc, 'max').limit;
      break;
    case 'object': {
      schema.type = 'object';
      const keys = desc.keys || {};
      schema.properties = Object.fromEntries(
        Object.entries(keys)
          .filter(([, d]) => d.flags?.result !== 'strip')
          .map(([k, d]) => [k, convert(d)])
      );
      const required = Object.entries(keys)
        .filter(([, d]) => d.flags?.presence === 'required')
        .map(([k]) => k);
      if (required.length) schema.required = required;
      break;
    }
    case 'alternatives':
      schema.oneOf = (desc.matches || []).map((m) => convert(m.schema));
      break;
    default:
      break;
  }

  // .valid(a, b) → enum ; .allow('', null) → nullable
  const values = allow.filter((v) => v !== null && v !== '');
  if (flags.only && values.length) schema.enum = values;
  if (allow.includes(null)) schema.nullable = true;
  if (flags.default !== undefined && typeof flags.default !== 'function' && typeof flags.default !== 'object')
    schema.default = flags.default;
  if (flags.description) schema.description = flags.description;
  return schema;
};

/** For a Joi object schema → [{ name, required, schema }] (query/path parameters). */
const toParameters = (joiSchema, location) => {
  if (!joiSchema) return [];
  const desc = joiSchema.describe();
  return Object.entries(desc.keys || {}).map(([name, d]) => ({
    name,
    in: location,
    required: location === 'path' || d.flags?.presence === 'required',
    schema: convert(d),
    ...(d.flags?.description && { description: d.flags.description }),
  }));
};

const toSchema = (joiSchema) => (joiSchema ? convert(joiSchema.describe()) : undefined);

module.exports = { toSchema, toParameters };
