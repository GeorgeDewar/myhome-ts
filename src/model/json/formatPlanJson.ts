import * as babelPlugin from "prettier/plugins/babel";
import * as estreePlugin from "prettier/plugins/estree";
import * as prettier from "prettier/standalone";
import prettierConfig from "../../../.prettierrc.json";
import type { Plan } from "../Plan";

const prettierOptions = {
  ...prettierConfig,
  parser: "json",
  plugins: [babelPlugin, estreePlugin],
  objectWrap: prettierConfig.objectWrap as "collapse",
};

export async function formatPlanJson(plan: Plan) {
  return formatPlanJsonText(JSON.stringify(plan.toJson()));
}

/** Formats a plan already turned into JSON, for formatting a snapshot later. */
export async function formatPlanJsonText(json: string) {
  return prettier.format(json, prettierOptions);
}
