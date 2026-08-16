# Evolved Creatures

A browser-based evolutionary simulation, inspired by Karl Sims' 1994 "Evolved Virtual Creatures." A population of simple physics-based bodies, each controlled by a tiny neural network, is evolved generation over generation via a genetic algorithm to walk. No gait is hand-designed — everything the creatures do is discovered through mutation, crossover, and selection pressure.

## Project Priority: This Must Be Fun to Watch

**The single most important success criterion for this project is that it is visually entertaining.** This is not a headless ML training script that happens to have a UI bolted on — the entire point is to sit back and watch a screen full of ridiculous, flailing, slowly-improving creatures and be delighted and surprised by what evolution comes up with. Every phase below should be evaluated first by "is this fun to watch happen" and second by "is this technically correct."

Concretely, that means:
- Simulation should run at a speed and scale where you can *see* individual creatures fail or succeed, not just read a fitness number.
- The UI should make the population's progress legible at a glance (live fitness graph, generation counter, a way to spot and watch the current best creature).
- Weird, ugly, or broken-looking creatures are a feature, not a bug — don't over-constrain the genome to only produce "sensible" bodies. The alien solutions are the whole point.
- When in doubt between a technically cleaner approach and a more visually satisfying one, choose the visually satisfying one.

## Concept Overview

- **Creature body**: a small procedurally-generated set of rigid rectangular segments ("limbs") connected by hinge/revolute joints, forming a simple articulated body.
- **Creature brain**: a minimal feedforward neural network (or oscillator-driven controller in the earliest phase) that reads joint angles and a phase/timer signal, and outputs torques to apply to each joint every physics tick.
- **Genome**: an encoding of both body plan (limb count, lengths, joint placement/angles) and brain (network weights), which can be mutated and recombined.
- **Fitness function**: primarily horizontal distance traveled in a fixed simulation window. Later phases may add alternative/combined fitness goals (speed, jump height, energy efficiency).
- **Evolutionary loop**: a population of ~30-50 creatures is simulated per generation (in parallel, visually, on screen). The top performers are selected, bred via crossover, and mutated to produce the next generation.

## Tech Stack

- **Everything client-side in the browser, JavaScript.** No backend for the core project — this keeps the loop fast (edit, refresh, watch) and means the visual simulation IS the tool, not a side effect of a headless training run.
- **2D physics via Matter.js.** 2D is deliberately chosen over 3D: it's dramatically easier to get right, easier to debug, and reads *more* visually interesting for this use case since a full population can be watched simultaneously on one screen without camera/occlusion issues. 3D is an explicit stretch goal / v2, not a starting requirement.
- **Rendering via HTML5 Canvas** (either Matter.js's built-in renderer or a custom canvas renderer layered on top of the physics engine — decide in Phase 1 based on how much visual control is needed).
- **Neural network controller**: hand-rolled feedforward net (no ML library needed) — small enough (a handful of inputs, 1-2 hidden nodes, a few outputs) that a from-scratch implementation is more transparent and easier to mutate directly than anything a library would offer.
- **No Python backend in the initial build.** If, after the core project is working and fun, there's a desire to log long runs, compare hyperparameters across many runs, or scale up population sizes beyond what's fun to render, a Python service (numpy for GA bookkeeping) fed via WebSocket is a reasonable extension — but this is explicitly out of scope until the core visual experience is solid.

## Development Phases

Each phase should end in something runnable and watchable — not just code that compiles. Treat each phase's "done" criteria as a demo you'd actually want to sit and watch.

### Phase 1 — Physics Sandbox (single hand-built creature)
Get the physics and rendering foundation working before any evolution exists.
- Set up Matter.js + canvas rendering in a browser page.
- Build one hard-coded creature: a few rectangular body segments connected by hinge joints.
- Allow manually-set/scripted joint torques (even just a hardcoded sine wave per joint) so the creature visibly wiggles/attempts to move.
- Ground/terrain for the creature to move across.
- **Done when**: a single hand-coded creature is on screen, physics looks stable (no exploding joints, no clipping through the ground), and you can watch it flop around.

### Phase 2 — Genome & Population (no evolution yet)
Introduce the data structures that will later be evolved, without wiring up selection yet.
- Define the genome format: body plan parameters (segment count, lengths, joint angles/limits) + brain parameters (network weights).
- Write a genome → creature-instance builder (spawns a physics body + controller from a genome).
- Generate a population of ~30-50 *random* genomes and simulate them all simultaneously on screen.
- Implement the fitness function: track horizontal distance traveled per creature over a fixed simulated time window, then stop/reset.
- **Done when**: a full population of random, mostly-broken-looking creatures is visibly attempting to move at once, and you get a fitness number per creature at the end of the run.

### Phase 3 — Selection, Crossover, Mutation (evolution begins)
Wire up the actual generational loop.
- Selection: rank population by fitness, keep top ~20%.
- Crossover: breed pairs of surviving genomes to produce offspring.
- Mutation: small random perturbations to body and brain parameters (tune mutation rate for visible-but-not-chaotic change generation-to-generation).
- Generational loop: run population → evaluate fitness → select/breed/mutate → repeat automatically.
- **Done when**: you can watch multiple generations run back-to-back without manual intervention, and best-of-generation fitness trends upward over time (even if noisily).

### Phase 4 — Watchability Polish
This phase is not optional polish — it's core to the project's purpose.
- Live fitness graph (best and average fitness per generation, updating in real time).
- Generation counter and other at-a-glance stats (population size, current best distance, etc).
- Visual distinction for the current leader (highlight color, trail line, or similar).
- A "hall of fame" replay: pause/replay the current best creature's run on demand.
- Speed controls (real-time / fast-forward / slow-motion) so both careful inspection and rapid generational progress are possible.
- **Done when**: someone with zero context could watch the screen for 60 seconds and understand what's happening and that it's improving, without reading any code or docs.

### Phase 5 — Deeper Evolution (stretch)
Once the core loop is solid and genuinely fun to watch, push further into "solutions nature would never find" territory.
- Evolve body plan complexity itself (variable limb count/topology), not just fixed-topology parameters.
- Click-to-inspect: click any creature to see its genome, body plan, and brain visualized.
- Alternative/combined fitness functions (speed, jump height, minimal energy use, obstacle traversal).
- Speciation or diversity-preservation mechanisms, if population converges too quickly to one gait.
- Save/load/export interesting genomes so favorite creatures can be revisited.

### Phase 6 — 3D (optional future direction)
Only after the 2D version is complete and satisfying. Re-evaluate at that point whether 3D (via Three.js + a 3D physics engine like Cannon-es or Ammo.js) is worth the added complexity, since much of the "wow" may already be achieved in 2D.

## Non-Goals (for now)
- No headless/backend-only training mode — the browser visualization is the primary interface, not an add-on.
- No attempt to match Karl Sims' original 3D creature morphologies exactly — this project should find its own visual identity.
- No premature performance optimization — clarity and watchability come first; optimize only if population size or simulation speed becomes a real bottleneck to the experience.