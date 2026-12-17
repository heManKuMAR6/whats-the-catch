// What an answer must look like, and how we check that it is true to the page.

export const SCHEMA = {
  type: "object",
  additionalProperties: false,
  required: ["catches"],
  properties: {
    catches: {
      type: "array",
      maxItems: 3,
      items: {
        type: "object",
        additionalProperties: false,
        required: ["type", "headline", "quote", "action"],
        properties: {
          type: {
            type: "string",
            enum: ["auto_renewal", "hidden_fee", "price_rise", "hard_to_cancel", "refund_limit", "usage_limit", "data_use", "legal_rights", "other"],
          },
          headline: { type: "string" },
          quote: { type: "string" },
          action: { type: "string" },
        },
      },
    },
  },
};

// Check 1: the shape. Supports only the JSON Schema features used above. Libraries
// such as Ajv build validators with eval(), which Chrome extensions block.
export function checkShape(value, schema = SCHEMA, path = "reply") {
  if (schema.type === "object") {
    if (value === null || typeof value !== "object" || Array.isArray(value)) return [`${path} must be an object`];
    const missing = schema.required.filter((key) => !Object.hasOwn(value, key)).map((key) => `${path}.${key} is missing`);
    const rest = Object.entries(value).flatMap(([key, item]) =>
      Object.hasOwn(schema.properties, key)
        ? checkShape(item, schema.properties[key], `${path}.${key}`)
        : [`${path}.${key} is not allowed`]);
    return [...missing, ...rest];
  }
  if (schema.type === "array") {
    if (!Array.isArray(value)) return [`${path} must be an array`];
    const tooMany = value.length > schema.maxItems ? [`${path} has ${value.length} items, the limit is ${schema.maxItems}`] : [];
    return [...tooMany, ...value.flatMap((item, i) => checkShape(item, schema.items, `${path}[${i}]`))];
  }
  if (typeof value !== schema.type) return [`${path} must be a ${schema.type}`];
  if (schema.enum && !schema.enum.includes(value)) return [`${path} must be one of: ${schema.enum.join(", ")}`];
  return value.trim() ? [] : [`${path} is empty`];
}

// Line breaks and curly quotes may differ. The words may not.
export function normalize(text) {
  return text.replace(/[‘’]/g, "'").replace(/[“”]/g, '"').replace(/\s+/g, " ").trim();
}

// Check 2: the evidence. Every quote must really be in the text.
function checkQuote({ quote }, pageText) {
  if (quote.trim().split(/\s+/).length < 4) return `"${quote}" is too short to be evidence, quote the whole sentence`;
  if (!pageText.includes(normalize(quote))) return `"${quote}" is not in the text word for word`;
  return null;
}

// Returns { shapeOk, catches, errors }. catches holds only those with a genuine quote.
export function checkReply(reply, pageText) {
  let data;
  try {
    data = JSON.parse(reply);
  } catch (error) {
    return { shapeOk: false, catches: [], errors: [`reply is not valid JSON: ${error.message}`] };
  }
  const shapeErrors = checkShape(data);
  if (shapeErrors.length) return { shapeOk: false, catches: [], errors: shapeErrors };

  const page = normalize(pageText);
  const problems = data.catches.map((item) => checkQuote(item, page));
  return {
    shapeOk: true,
    catches: data.catches.filter((_, i) => !problems[i]),
    errors: problems.filter(Boolean),
  };
}
