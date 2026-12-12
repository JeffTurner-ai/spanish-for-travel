export const pronunciation = 'Use standard Castilian Spanish from central Spain (Madrid) as the pronunciation model. Use distinción: pronounce z and c before e or i as /θ/ (the th in English thin), and s as /s/. In gracias, the c is /θ/ and the final s is /s/. Keep this natural at every speed.';

export const accents = [
  ['es', 'Castilian', 'Madrid, Spain', 'es-ES', pronunciation],
  ['mx', 'Mexican', 'Mexico City, Mexico', 'es-MX', 'Use the natural educated Spanish of Mexico City with clear vowels and consonants.'],
  ['ar', 'Rioplatense', 'Buenos Aires, Argentina', 'es-AR', 'Use Buenos Aires Spanish with natural porteño melody and a soft sh sound for ll and consonantal y.'],
  ['co', 'Colombian', 'Bogotá, Colombia', 'es-CO', 'Use the Spanish of Bogotá, with measured Andean rhythm and clear final consonants.'],
  ['pr', 'Caribbean', 'San Juan, Puerto Rico', 'es-PR', 'Use the natural cadence of San Juan, Puerto Rico, with light syllable-final s aspiration where natural.'],
  ['cl', 'Chilean', 'Santiago, Chile', 'es-CL', 'Use the natural rhythm of Santiago, Chile, with gently softened syllable-final s where natural.']
].map(([id, name, region, lang, instruction]) => ({
  id, name, region, lang, instruction: instruction + (id === 'es' ? '' : ' Use seseo, the same /s/ for s, z and soft c. Keep it clear for beginners without exaggeration.')
}));
export const accentFor = id => accents.find(a => a.id === id);
export const sampleText = 'Buenos días. ¿Me trae un café con leche y un vaso de agua, por favor? Muchas gracias.';
