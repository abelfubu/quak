export type DatabaseEngine = "postgres" | "mysql" | "sqlite";
export type SqlFormatterLanguage = "postgresql" | "mysql" | "sqlite";

/** Database-specific behavior exposed to editor and schema features. */
export interface SqlDialect {
  id: DatabaseEngine;
  identifierQuote: '"' | "`";
  formatterLanguage: SqlFormatterLanguage;
  supportsSchemas: boolean;
  unquotedIdentifierCase: "lower" | "preserve";
  supportsDollarQuotedStrings: boolean;
  supportsTransactionalExplainAnalyze: boolean;
  quoteIdentifier(identifier: string): string;
}

function dialect(
  id: DatabaseEngine,
  identifierQuote: '"' | "`",
  formatterLanguage: SqlFormatterLanguage,
  options: Pick<SqlDialect, "supportsSchemas" | "unquotedIdentifierCase" | "supportsDollarQuotedStrings" | "supportsTransactionalExplainAnalyze">,
): SqlDialect {
  return {
    id,
    identifierQuote,
    formatterLanguage,
    ...options,
    quoteIdentifier: (identifier) =>
      `${identifierQuote}${identifier.split(identifierQuote).join(identifierQuote + identifierQuote)}${identifierQuote}`,
  };
}

export const DIALECTS: Record<DatabaseEngine, SqlDialect> = {
  postgres: dialect("postgres", '"', "postgresql", {
    supportsSchemas: true,
    unquotedIdentifierCase: "lower",
    supportsDollarQuotedStrings: true,
    supportsTransactionalExplainAnalyze: true,
  }),
  mysql: dialect("mysql", "`", "mysql", {
    supportsSchemas: false,
    unquotedIdentifierCase: "preserve",
    supportsDollarQuotedStrings: false,
    supportsTransactionalExplainAnalyze: false,
  }),
  sqlite: dialect("sqlite", '"', "sqlite", {
    supportsSchemas: false,
    unquotedIdentifierCase: "preserve",
    supportsDollarQuotedStrings: false,
    supportsTransactionalExplainAnalyze: false,
  }),
};

export function getDialect(engine: DatabaseEngine = "postgres"): SqlDialect {
  return DIALECTS[engine];
}
