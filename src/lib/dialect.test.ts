import { describe, expect, it } from "vitest";
import { DIALECTS, getDialect } from "./dialect";

describe("SQL dialects", () => {
  it("keeps PostgreSQL capabilities and identifier quoting", () => {
    const dialect = getDialect("postgres");
    expect(dialect.quoteIdentifier("userId")).toBe('"userId"');
    expect(dialect.quoteIdentifier('odd"name')).toBe('"odd""name"');
    expect(dialect.formatterLanguage).toBe("postgresql");
    expect(dialect.supportsTransactionalExplainAnalyze).toBe(true);
  });

  it("quotes MySQL identifiers with backticks without enabling PostgreSQL behavior", () => {
    const dialect = getDialect("mysql");
    expect(dialect.quoteIdentifier("orderItems")).toBe("`orderItems`");
    expect(dialect.quoteIdentifier("odd`name")).toBe("`odd``name`");
    expect(dialect.supportsDollarQuotedStrings).toBe(false);
    expect(dialect.supportsTransactionalExplainAnalyze).toBe(false);
  });

  it("provides SQLite quoting without claiming schemas or PostgreSQL explain safety", () => {
    expect(getDialect("sqlite").quoteIdentifier("createdAt")).toBe('"createdAt"');
    expect(DIALECTS.sqlite.supportsSchemas).toBe(false);
    expect(DIALECTS.sqlite.supportsTransactionalExplainAnalyze).toBe(false);
  });
});
