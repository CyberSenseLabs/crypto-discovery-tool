import { Validator, type Schema } from "@cfworker/json-schema";
import bomSchema from "@/lib/cbom/schema/bom-1.6.SNAPSHOT.schema.json";
import jsfSchema from "@/lib/cbom/schema/jsf-0.82.SNAPSHOT.schema.json";
import spdxSchema from "@/lib/cbom/schema/spdx.SNAPSHOT.schema.json";

/*
 * Validates a BOM against the bundled CycloneDX 1.6 schema. This validator
 * interprets the schema instead of compiling it to code, so it runs under the
 * site's strict Content-Security-Policy (no eval), and nothing is fetched.
 */

export interface ValidationResult {
  valid: boolean;
  /** Human-readable problems, at most 20. */
  errors: string[];
}

const BASE = "http://cyclonedx.org/schema/";
let validator: Validator | undefined;

function getValidator(): Validator {
  if (!validator) {
    validator = new Validator(bomSchema as unknown as Schema, "7", false);
    // Registered under the file names the BOM schema refers to.
    validator.addSchema(spdxSchema as unknown as Schema, `${BASE}spdx.SNAPSHOT.schema.json`);
    validator.addSchema(jsfSchema as unknown as Schema, `${BASE}jsf-0.82.SNAPSHOT.schema.json`);
  }
  return validator;
}

export function validateCbom(bom: unknown): ValidationResult {
  const result = getValidator().validate(bom);
  if (result.valid) return { valid: true, errors: [] };
  const errors = result.errors
    .filter((e) => !["properties", "items", "$ref", "additionalProperties"].includes(e.keyword) || e.error.includes("not allowed"))
    .map((e) => `${e.instanceLocation}: ${e.error}`);
  return {
    valid: false,
    errors: (errors.length > 0 ? errors : result.errors.map((e) => `${e.instanceLocation}: ${e.error}`)).slice(0, 20),
  };
}

/** Lowercase hex SHA-256 of the exact bytes that are downloaded. */
export async function sha256Hex(bytes: Uint8Array<ArrayBuffer>): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
}
