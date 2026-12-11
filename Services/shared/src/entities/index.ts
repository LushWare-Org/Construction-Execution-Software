import { COST_ENTITIES } from "./cost.js";
import { FIELD_ENTITIES } from "./field.js";
import { PROJECTS_ENTITIES } from "./projects.js";
import { RESOURCES_ENTITIES } from "./resources.js";
import type { EntityDefinition, ServiceName } from "./types.js";

export * from "./types.js";

export const ENTITIES = { ...COST_ENTITIES, ...RESOURCES_ENTITIES, ...FIELD_ENTITIES, ...PROJECTS_ENTITIES };

export type EntityKey = keyof typeof ENTITIES;
export const ENTITY_KEYS = Object.keys(ENTITIES) as EntityKey[];

export function entity(key: EntityKey): EntityDefinition {
  return ENTITIES[key];
}

export function entitiesOf(service: ServiceName): EntityKey[] {
  return ENTITY_KEYS.filter((key) => entity(key).service === service);
}
