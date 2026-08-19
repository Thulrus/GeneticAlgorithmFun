// Matter.js collision categories (bitmask-based, distinct from the per-creature
// collisionFilter.group used to keep a creature's own body parts from colliding
// with each other). Ground and creatures collide with each other, but a
// creature's category/mask deliberately excludes every other creature — so a
// full population can occupy the same physics world without shoving each
// other around, which would otherwise make walk-cycle fitness unfair.
export const CATEGORY_GROUND = 0x0002;
export const CATEGORY_CREATURE = 0x0004;
