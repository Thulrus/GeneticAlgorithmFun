// Genome <-> plain-JSON conversion, for exporting a favorite creature to a
// file and reloading it later (this session or a different one). The
// schemaVersion lets a genome-format change (like the Phase 5 move to
// multi-segment limbs, or the version-4 move to sensed/coordinated brains)
// reject a stale file loudly on import instead of silently misinterpreting
// it.
import { BRAIN_WEIGHT_COUNT } from './genome.js';

export const GENOME_SCHEMA_VERSION = 4;

export function serializeGenome(genome) {
  return {
    schemaVersion: GENOME_SCHEMA_VERSION,
    body: {
      limbs: genome.body.limbs.map((limb) => ({
        attachFrac: limb.attachFrac,
        segments: limb.segments.map((segment) => ({ ...segment })),
        weights: limb.weights.map((weights) => Array.from(weights)),
      })),
    },
  };
}

export function deserializeGenome(json) {
  if (!json || typeof json !== 'object') {
    throw new Error('Not a genome file');
  }
  if (json.schemaVersion !== GENOME_SCHEMA_VERSION) {
    throw new Error(`Unsupported genome schema version: ${json.schemaVersion}`);
  }
  const limbs = json.body?.limbs;
  if (!Array.isArray(limbs) || limbs.length === 0) {
    throw new Error('Malformed genome file');
  }
  for (const limb of limbs) {
    if (
      typeof limb.attachFrac !== 'number' ||
      !Array.isArray(limb.segments) ||
      !Array.isArray(limb.weights) ||
      limb.segments.length !== limb.weights.length ||
      limb.segments.length === 0
    ) {
      throw new Error('Malformed genome file');
    }
    for (const segment of limb.segments) {
      if (segment.actuatorType !== 'rotate' && segment.actuatorType !== 'oscillate') {
        throw new Error('Malformed genome file');
      }
    }
    for (const weights of limb.weights) {
      if (!Array.isArray(weights) || weights.length !== BRAIN_WEIGHT_COUNT) {
        throw new Error('Malformed genome file');
      }
    }
  }

  return {
    body: {
      limbs: limbs.map((limb) => ({
        attachFrac: limb.attachFrac,
        segments: limb.segments.map((segment) => ({ ...segment })),
        weights: limb.weights.map((weights) => Float32Array.from(weights)),
      })),
    },
  };
}
