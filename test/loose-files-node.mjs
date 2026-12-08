// Loose files and folders in the drop box (js/loose-files.js), no Java needed:
//   node test/loose-files-node.mjs
import { createRequire } from 'module';
const require = createRequire(import.meta.url);
const JSZip = require('../js/vendor/jszip.min.js');
const { tidyPaths, zipLooseFiles, isSingleZipOrCsv } = await import('../js/loose-files.js');
const { readCanvasZip } = await import('../js/canvas-zip.js');

let bad = 0;
const eq = (label, got, want) => {
  const ok = JSON.stringify(got) === JSON.stringify(want);
  if (!ok) bad++;
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${label}${ok ? '' : `\n     got  ${JSON.stringify(got)}\n     want ${JSON.stringify(want)}`}`);
};
const f = (name, text = `public class ${name.split('.')[0]} {}`) => new File([text], name);
const one = async (list) => {
  const zip = await zipLooseFiles(list, JSZip);
  const students = await readCanvasZip(await zip.arrayBuffer(), JSZip);
  return { zip: zip.name, students: students.map((s) => `${s.name}: ${s.files.map((x) => x.name).sort().join(' ')}`) };
};

eq('tidy: one student folder kept', tidyPaths(['DogPizza/Dog.java', 'DogPizza/Main.java']), ['DogPizza/Dog.java', 'DogPizza/Main.java']);
eq('tidy: student/project kept', tidyPaths(['Aiden/DogPizza/Dog.java', 'Aiden/DogPizza/Main.java']), ['Aiden/DogPizza/Dog.java', 'Aiden/DogPizza/Main.java']);
eq('tidy: class folder dropped', tidyPaths(['P3/Aiden/Dog.java', 'P3/Maya/Dog.java']), ['Aiden/Dog.java', 'Maya/Dog.java']);
eq('single zip', isSingleZipOrCsv([{ file: f('subs.zip', '') }]), true);
eq('loose files not single', isSingleZipOrCsv([{ file: f('Dog.java') }]), false);

const dog = [f('Dog.java'), f('Main.java'), f('Pizza.java'), new File([new Uint8Array([137, 80, 78, 71])], 'DogPizza_TestCases.png')];
eq('picked files (no folder)', await one(dog.map((file) => ({ file, path: file.name }))),
  { zip: 'files.zip', students: ['Student: Dog.java DogPizza_TestCases.png Main.java Pizza.java'] });
eq('picked folder DogPizza', await one(dog.map((file) => ({ file, path: `DogPizza/${file.name}` }))),
  { zip: 'DogPizza.zip', students: ['DogPizza: Dog.java DogPizza_TestCases.png Main.java Pizza.java'] });
eq('dropped AidenFoster folder', await one(dog.map((file) => ({ file, path: `AidenFoster/DogPizza/${file.name}` }))),
  { zip: 'AidenFoster.zip', students: ['AidenFoster: Dog.java DogPizza_TestCases.png Main.java Pizza.java'] });
eq('folder of two students', await one([
  { file: f('Dog.java'), path: 'Period3/AidenFoster/DogPizza/Dog.java' },
  { file: f('Dog.java'), path: 'Period3/MayaLee/Dog.java' }]),
  { zip: 'files.zip', students: ['AidenFoster: Dog.java', 'MayaLee: Dog.java'] });
eq('Canvas-named loose files', await one([
  { file: f('Main.java', 'class Main{}'), path: 'smithjordan_111_222_Main.java' },
  { file: f('Main.java', 'class Main{}'), path: 'leemaya_333_444_Main.java' }]),
  { zip: 'files.zip', students: ['Leemaya: Main.java', 'Smithjordan: Main.java'] });
const a = await zipLooseFiles(dog.map((file) => ({ file, path: file.name })), JSZip);
const b = await zipLooseFiles(dog.map((file) => ({ file, path: file.name })), JSZip);
eq('same files, same zip size (saved results)', a.size, b.size);

console.log(bad ? `\n${bad} failed` : '\nall passed');
process.exit(bad ? 1 : 0);
