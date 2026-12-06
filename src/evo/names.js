// Silly pseudo-Latin names for clades (lineages). A name makes it much easier
// to root for a lineage as it sweeps through the population.

const START = ['Wob', 'Flop', 'Skit', 'Glor', 'Zib', 'Plon', 'Quib', 'Snor', 'Frum', 'Dob', 'Hup', 'Krel',
  'Mib', 'Trun', 'Bleb', 'Yorp', 'Gast', 'Vrin', 'Scuttl', 'Jank', 'Wimb', 'Toddl', 'Squam', 'Lurch',
  'Bop', 'Nub', 'Grib', 'Shuff', 'Zoop', 'Kerf', 'Plimb', 'Waddl', 'Trot', 'Hopp', 'Spronk', 'Flail'];
const MID = ['', '', 'a', 'o', 'i', 'u', 'er', 'el', 'ab', 'un', 'ix', 'om'];
const END = ['us', 'ia', 'ax', 'odon', 'opus', 'osaur', 'ella', 'ipes', 'ulus', 'ator', 'iformes', 'oides',
  'ops', 'onyx', 'ura', 'imus'];

export function cladeName(rand = Math.random) {
  const pick = (a) => a[Math.floor(rand() * a.length)];
  return pick(START) + pick(MID) + pick(END);
}
