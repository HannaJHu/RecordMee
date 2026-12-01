const test = require('node:test');
const assert = require('node:assert');
const { kicadText, fileText, parseSexpr } = require('../src/main/filetext');

const PCB = `(kicad_pcb (version 20240108) (general (thickness 1.6))
  (layers (0 "F.Cu" signal) (31 "B.Cu" signal) (44 "Edge.Cuts" user))
  (net 0 "") (net 1 "GND") (net 2 "+24V_A")
  (footprint "Capacitor_THT:CP_Radial" (property "Reference" "C1") (property "Value" "2200uF")
    (pad "1" thru_hole circle (net 2 "+24V_A")) (pad "2" thru_hole circle (net 1 "GND")))
  (segment (start 0 0) (end 1 1) (width 2.4) (layer "F.Cu") (net 2))
  (via (at 1 1) (net 1))
  (zone (net 1) (net_name "GND") (layer "B.Cu")))`;

test('a KiCad board becomes a short parts, nets and widths summary', () => {
  const t = kicadText(PCB, 'board.kicad_pcb');
  assert.match(t, /2 copper layers \(F\.Cu, B\.Cu\), 1\.6 mm thick, 1 parts, 2 nets, 1 vias/);
  assert.match(t, /C1 2200uF \[Capacitor_THT:CP_Radial\]: 1=\+24V_A, 2=GND/);
  assert.match(t, /\+24V_A: 2\.4/);
  assert.match(t, /GND on B\.Cu/);
});

test('a KiCad schematic lists its parts, not power symbols', () => {
  const sch = `(kicad_sch (symbol (lib_id "Device:R") (property "Reference" "R1") (property "Value" "10k"))
    (symbol (lib_id "power:GND") (property "Reference" "#PWR01") (property "Value" "GND")) (label "GAP1"))`;
  const t = kicadText(sch, 's.kicad_sch');
  assert.match(t, /R1 10k \[Device:R\]/); assert.doesNotMatch(t, /#PWR/); assert.match(t, /NET LABELS: GAP1/);
});

test('reads text files, skips unknown types, handles quotes', async () => {
  assert.equal(await fileText('a.txt', Buffer.from('hello')), 'hello');
  assert.equal(await fileText('a.exe', Buffer.from('x')), null);
  assert.deepEqual(parseSexpr('(a "b \\"c\\"" (d 1))'), ['a', 'b "c"', ['d', '1']]);
});
