import { rowToObject, type CellValue, type QueryColumn } from "./sql";

export const ROW_TYPE_LANGUAGES = [
  { value: "zod", label: "Zod schema" },
  { value: "elixir", label: "Elixir" },
  { value: "typescript", label: "TypeScript" },
  { value: "rust", label: "Rust" },
  { value: "go", label: "Go" },
  { value: "python", label: "Python" },
  { value: "csharp", label: "C#" },
  { value: "java", label: "Java" },
  { value: "kotlin", label: "Kotlin" },
  { value: "swift", label: "Swift" },
] as const;

export type RowTypeLanguage = (typeof ROW_TYPE_LANGUAGES)[number]["value"];

export function defaultRowTypeName(title: string): string {
  const withoutMetadata = title.trim().replace(/\s+[•·].*$/, "").replace(/\.sql$/i, "");
  const base = withoutMetadata.split(".").pop() ?? "Query";
  const words = base.match(/[A-Za-z0-9]+/g) ?? [];
  let name = words.map((word) => word[0].toUpperCase() + word.slice(1)).join("") || "Query";
  if (/^\d/.test(name)) name = `Result${name}`;
  return name.endsWith("Row") ? name : `${name}Row`;
}

/** Infer language-native types locally from the active row. */
export async function generateRowType(
  columns: QueryColumn[],
  values: CellValue[],
  language: RowTypeLanguage,
  typeName: string,
): Promise<string> {
  if (!columns.length || values.length === 0) throw new Error("No row selected");
  const { InputData, getTargetLanguage, jsonInputForTargetLanguage, quicktype } = await import("quicktype-core");
  if (language === "zod") {
    const targetLanguage = getTargetLanguage("typescript");
    const jsonInput = jsonInputForTargetLanguage(targetLanguage);
    await jsonInput.addSource({ name: typeName.trim(), samples: [JSON.stringify(rowToObject(columns, values))] });
    const inputData = new InputData();
    inputData.addInput(jsonInput);
    const result = await quicktype({
      inputData,
      lang: targetLanguage,
      rendererOptions: { "just-types": "true" },
    });
    return tsInterfacesToZod(result.lines.join("\n"));
  }
  const targetLanguage = getTargetLanguage(language);
  const jsonInput = jsonInputForTargetLanguage(targetLanguage);
  await jsonInput.addSource({
    name: typeName.trim(),
    samples: [JSON.stringify(rowToObject(columns, values))],
  });
  const inputData = new InputData();
  inputData.addInput(jsonInput);
  const justTypes = targetLanguage.optionDefinitions.some((option) => option.name === "just-types");
  const result = await quicktype({
    inputData,
    lang: targetLanguage,
    rendererOptions: justTypes ? { "just-types": "true" } : {},
  });
  return result.lines.join("\n");
}

/** Convert quicktype's dependency-free interfaces into an equivalent Zod schema. */
function tsInterfacesToZod(source: string): string {
  const fields: Record<string, { expr: string; optional: boolean }> = {
    boolean: { expr: "z.boolean()", optional: false },
    true: { expr: "z.boolean()", optional: false },
    false: { expr: "z.boolean()", optional: false },
    number: { expr: "z.number()", optional: false },
    string: { expr: "z.string()", optional: false },
    null: { expr: "z.null()", optional: false },
    any: { expr: "z.unknown()", optional: false },
    Date: { expr: "z.coerce.date()", optional: false },
  };
  const convertType = (type: string): string => {
    let expr = type.trim().replace(/;$/, "").trim();
    if (expr.endsWith("[]")) return `z.array(${convertType(expr.slice(0, -2))})`;
    if (expr === "null") return "z.null()";
    if (expr.includes("|")) {
      const parts = expr.split("|").map((part) => part.trim()).filter(Boolean);
      const nonNull = parts.filter((part) => part !== "null");
      if (nonNull.length === 1) return `${convertType(nonNull[0])}.nullable()`;
      return `z.union([${nonNull.map(convertType).join(", ")}])${parts.length !== nonNull.length ? ".nullable()" : ""}`;
    }
    if (fields[expr]) {
      if (fields[expr].optional) return `${fields[expr].expr}.optional()`;
      return fields[expr].expr;
    }
    return `${expr}Schema`;
  };
  const interfaces: Array<{ name: string; declaration: string; body: string }> = [];
  const exports: string[] = [];
  for (const match of source.matchAll(/export interface (\w+)\s*\{([\s\S]*?)\n\}/g)) {
    const [, name, body] = match;
    const properties = [...body.matchAll(/^\s{4}(?:"([^"]+)"|(\w+))(\?)?:\s*(.+);$/gm)];
    const lines = properties.map((property) => {
      const key = property[1] ?? property[2];
      let expr = convertType(property[4]);
      if (property[3]) expr += ".optional()";
      return `    ${JSON.stringify(key)}: ${expr},`;
    });
    interfaces.push({ name, body, declaration: `const ${name}Schema = z.object({\n${lines.join("\n")}\n});` });
    exports.push(`export { ${name}Schema };`);
  }
  if (!interfaces.length) throw new Error("Could not generate a Zod schema");
  const declarations: string[] = [];
  const emitted = new Set<string>();
  const visiting = new Set<string>();
  const emit = (name: string) => {
    if (emitted.has(name) || visiting.has(name)) return;
    visiting.add(name);
    const current = interfaces.find((item) => item.name === name)!;
    for (const dependency of interfaces) {
      if (dependency.name !== name && new RegExp(`\\b${dependency.name}\\b`).test(current.body)) emit(dependency.name);
    }
    visiting.delete(name);
    emitted.add(name);
    declarations.push(current.declaration);
  };
  for (const item of interfaces) emit(item.name);
  return `import { z } from "zod";\n\n${declarations.join("\n\n")}\n\n${exports.join("\n")}\n`;
}