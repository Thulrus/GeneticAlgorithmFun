# Strange Gaits

**Watch creatures evolve to walk. Nobody teaches them how.**

▶ **[Play it here](https://thulrus.github.io/GeneticAlgorithmFun/)**

Pick a body (or draw your own), pick a challenge, and press go. Every creature starts with a random brain and no idea how to move. The ones that do slightly better get to have offspring, with a few random mutations. A few hundred generations later you'll see creatures scuttling on their backs, cartwheeling, pogo-hopping, or, now and then, actually walking. Each of those was found by evolution. None of them were designed.

## What you can do

- **Six body plans**: Biped, Quadruped, Inchworm, Hopper, Tripod, and Ring (no legs at all, so it has to work out rolling). There's also a **Surprise me** random beast.
- **Build your own** creature in the editor: drag to draw bones, and wherever bones meet, a muscle forms. A wiggle test shows your design flailing with random muscles before you commit.
- **Eight challenges**: Sprint, No Faceplants (head touches the ground = out), Rolling Hills, Staircase, Hurdles, Moon Sprint (⅙ gravity), Ice Rink, and High Jump.
- **Watch every generation race** as ghosts (toggle **Every gen** to make evolution wait for you). The current leader glows and leaves footprints, so you can read its gait.
- **Lineages chart**: when a mutant smashes the record, it founds a new, named lineage with its own colour. You can watch its genes sweep through the population and push older lineages to extinction.
- **Race of champions**: record holders from across history race side by side, so you can see how far evolution has come.
- **🧠 Brain view**: watch the neural network of any creature fire in real time.
- **Hall of fame & field notes**: every record and takeover is logged. Click any of them to replay it.
- **Share**: copies a link containing the champion's genome. Whoever opens it watches your creature, then keeps evolving its descendants.

## How it works

| Piece | What it is |
|---|---|
| **Body** | Rigid capsules ("bones") joined by motorised hinges, simulated in 2D with [planck.js](https://piqnt.com/planck.js/) (a Box2D port). |
| **Brain** | A small neural network per creature. Inputs: an internal clock, every joint angle, which bones touch the ground, body tilt/spin/velocity. Outputs: a target angle for every joint. |
| **Genome** | All of the brain's weights, the clock speed, and (optionally) small nudges to the skeleton's shape. |
| **Selection** | Tournament selection with elitism. Crossover swaps whole neurons between parents, then Gaussian mutation nudges a few connections. |
| **Lineages** | A child that beats the all-time record by a clear margin founds a new clade. The chart is a Muller plot of clade shares per generation. |

**Every replay is exact.** Each creature runs in its own fresh physics world, so the simulation is deterministic. Evolution evaluates creatures flat out in a pool of Web Workers. The stage then re-simulates them on the main thread, bit for bit, so what you watch is exactly the run that was scored.

## Development

```bash
npm install
npm run dev        # local dev server
npm run build      # production build into dist/
npm run headless -- biped upright 50 60   # evolve in Node, no browser: <body> <challenge> <gens> <pop>
```

Pushing to `main` deploys to GitHub Pages via `.github/workflows/deploy.yml`.

```text
src/
  sim/        physics creature, brain, genome, terrain, challenges, body presets
  evo/        genetic algorithm, worker pool, evaluation worker, clade names
  ui/         stage renderer, charts, creature editor, brain view, drawing helpers
  main.js     wires it all together
```
