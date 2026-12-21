# ModelKit agent guide

ModelKit builds Blockbench-compatible Minecraft models (cuboids + one texture) from short script lines.
Output: `.bbmodel` (opens in Blockbench), Java item/block `.json`, and `.png`.

How to send scripts: use the MCP tool `modelkit_run`, or `POST http://localhost:7788/run?agent=ROLE` with the script as the body.
Check your work with `modelkit_view` or `GET /sheet.png` (4 angles in one image), and read the model with `modelkit_state` or `GET /state`.
Send many lines per call (20–80 is ideal). Each call returns only `ok N ops` or `line N: error`.

## Clicking instead of scripting (computer-use agents)
Open `http://localhost:7788/?agent=ROLE`. The left panel has buttons for everything:
- **Parts:** set name/from/to, then **+ Box / + Plane / + Taper / + Arc / + Shards**. Use X±/Y±/Z± to nudge and ⟲/⟳ to rotate; **Duplicate**, **Mirror X**, **Delete**.
- **Click a part in the 3D view** to select it (it's outlined). **Face** chooses which sides to paint.
- **Colour:** pick a palette, press **Load palette**, then click a swatch.
- **Paint** buttons apply to the selected part and face. **Pencil** paints single texture pixels by clicking or dragging on the texture.
Every button sends one script line, so clicks show up in the log and are undoable. Scripting is still much cheaper: a clicking agent needs a screenshot after each step.

## Syntax
One command per line: `cmd args key=value`. Comments start with `//`. `set k v` defines `$k`.
Units are Minecraft pixels (one block = 16). Java item models must stay within -16..32.

### Setup (before any element)
| line | meaning |
|---|---|
| `name my_item` | Output file name |
| `density 4` | Texels per unit. Use 2 for blocks and 4 for detailed weapons/items. The texture grows automatically. |
| `palette gold #2a0f06 #5c2208 … #fff6c8` | Named ramp, dark → light, 4–8 colours. Use with `gold.0` … `gold.N`. |
| `preset gold steel ruby` | Load tested palettes: gold steel silver iron bronze copper jade emerald ruby sapphire amethyst ice flame void obsidian bone leather wood cloth_red shadow. `preset gold as=trim` renames one. Prefer these to inventing colours. |
| `ramp jade #22a079 n=6 shift=22` | Auto-generated hue-shifted ramp from one mid colour |

### Geometry
| line | meaning |
|---|---|
| `el NAME x1 y1 z1 x2 y2 z2 [g=group] [r=z:22.5] [o=x,y,z]` | Cuboid. `r` = axis:angle, `o` = pivot (default centre). A zero thickness gives a two-sided plane. |
| `taper NAME x1 y1 z1 x2 y2 z2 [n=4] [end=0.25] [start=1] [bend=0] [axis=y] [bendaxis=x] [scale=width\|both]` | Narrows in `n` steps (width only by default, so blades keep their thickness; `scale=both` for spikes and horns; `flip=1` narrows toward the low end instead, for downward or leftward points) toward the far end of `axis` (blade points, horns, spikes). `bend` shifts the tip sideways along a curve. Makes `NAME_1..n` in group `NAME`. |
| `arc NAME cx cy cz radius a0 a1 [n=6] [w=1] [w2=w] [t=0.5]` | Curved chain in the XY plane. Add `snap=1` to round angles to Java's 22.5° steps. angles in degrees (0 = +x, 90 = +y), `w`→`w2` = width from start to end, `t` = depth. Use it for scythes, hooks, crescents and curved guards. Makes `NAME_1..n` in group `NAME`. |
| `scatter NAME cx cy cz radius count [size=0.5] [seed=1] [spread=xy\|xyz]` | Floating fragments around a point (embers, shards, petals, sparks). Paint them with `fill NAME`. |
| `copy SRC NEW dx dy dz` | Duplicate. It **shares SRC's texture** (free detail). Add `uv=new` to give it its own texture. |
| `mirror SRC NEW axis=x c=8` | Mirror across a plane, sharing the texture |
| `move PAT dx dy dz` · `rot PAT z:45` · `del PAT` · `hide NAME.face` | `PAT` can use `*`, e.g. `blade_*` or a group name |

Shapes are painted by their group name (`fill blade steel.3` paints every segment). Arc segments use any angle, so the Java `.json` warns about them; the `.bbmodel` keeps them exactly.
Each element automatically gets its own box-UV block on the texture, so you never deal with UV maths.

### Macros (shorter scripts)
`def stud = el stud_%1 %1 9 7 %2 10 9 | fill stud_%1 gold.4 | edgelight stud_%1` defines a macro on one line, with parts separated by `|`.
`use stud 4 5` then runs it with `%1`, `%2` … replaced. Use macros for anything repeated with different positions: studs, gems, spikes, teeth.

### Texture ops: `op TARGET args`
TARGET is `name` (all faces), `name.north`, `name.sides`, `name.ends` (up+down), `name.sides+up`, a list `a,b.up,c*`,
or a raw atlas rect `#x,y,w,h`. Coordinates inside ops are face-local (0,0 = top-left of the face; negative = from the right/bottom).
| op | use |
|---|---|
| `fill T gold.3` | Base colour (`clear` erases) |
| `steps T jade dir=down from=1 to=4` | Stepped ramp across the face (dir: down/up/left/right). Clean bands, never airbrushed. |
| `noise T [ramp] amt=0.3 step=1` | Shift random pixels ±1 along their ramp to break flat areas |
| `shade T [ramp] k=1` | Bake light: top faces +1, north/west 0, south/east −1, bottom −2, and a vertical falloff on the sides |
| `bevel T [ramp] w=1` | Light top-left rim and dark bottom-right rim (metal, trims) |
| `outline T gold.0 edges=all\|t\|b\|l\|r\|lr\|tb` | Dark border lines (separation between parts) |
| `stripes T gold.4 w=3 gap=4 dir=diag\|anti\|h\|v off=0` | Wraps and bands. Diagonals continue across the side faces. |
| `meander T gold.2 s=1` · `scales T gold.2` | Greek-key ornament and dragon/fish scales |
| `veins T jade.1 n=4 len=10` · `speckle T c d=0.06` | Cracks/veins in stone, jade and wood; sparse highlights |
| `gem T ice [x y w h]` | Cabochon gem with a rim, lit body and a 1px specular highlight |
| `px T u,v u,v … c` · `line T u0 v0 u1 v1 c` · `rect T u v w h c` | Hand-placed pixels (eyes, rivets, glints) |
**Highlight and shadow passes** (run after `fill`/`steps`/`noise`, before the final `shade`):
| op | use |
|---|---|
| `edgelight T [ramp] k=2 w=1 sides=tl` | Bright rim on the lit edges. Use it on every blade edge, guard and trim. |
| `ridge T [ramp] k=2 w=1 dir=v` | Bright centre line with darker flanks: the blade bevel |
| `ao T [ramp] k=1 w=2 sides=b` | Contact shadow toward edges where parts meet (under guards, around gems) |
| `glint T #fff [armColour] n=2` | Small 4-point sparkles on metal and gems. Use a few, not dozens. |
For the ramp argument, leave it out and each pixel uses **its own** ramp, so `shade a,b,c` lights gold, wood and jade correctly in one line.
Every op accepts `a=0.5` (opacity) and `seed=N`. `layer NAME blend=normal|multiply|add|screen a=1` switches the paint layer.

## Quality rules (what separates good work from slop)
1. **No flat fills.** Every material gets at least `fill` + `noise` + `shade`. Metal also gets `bevel`. Trims get `outline`.
2. **Use hue-shifted ramps with 5–7 steps**, never one colour darkened. Shadows lean red/violet and highlights lean yellow/cyan.
3. **Separate parts with value.** Use dark outlines where parts meet, a light top rim and a dark underside. Squint test: the silhouette and the parts must read in the 4-angle sheet.
4. **Add a focal detail and a motif:** gems, eyes, engraved patterns (`meander`), wraps (`stripes`), cloth tassels. Avoid evenly distributed noise everywhere.
5. **Match density to the subject.** Use `density 4` for hand-held weapons. Don't mix texel sizes within one model.
6. **Silhouette first.** For flat blades, use a `plane` plus `cut shape=point` or `taper` (smooth). For thick parts use `taper` for points and spikes and `arc` for curves, never a single plain box for a blade. Layer parts at different depths. Use planes for cloth, fins and ribbons. Use 8–12 segments for smooth shapes.
7. Reuse geometry with `copy` and `mirror`, so the texture is painted once and stays consistent and cheap.
8. Run `modelkit_lint` (or `GET /lint`) and fix everything it lists.
9. Check `modelkit_view` after each major pass and fix what reads poorly. Don't stop at the first version.

## Multi-agent split (up to 5 agents, each with a different `agent=` name)
1. **blockout**: `name`, `density`, `palette`s, then all `el`/`copy`/`mirror`. It finishes before the others paint.
2. **metal**: gold, steel and trims: fill, noise, shade, bevel, meander, outline, eyes/rivets.
3. **organic**: wood, leather, wraps and cloth: fill, stripes, noise, shade.
4. **gem**: blades, crystals and jade: steps, veins, gem, shade.
5. **review**: views the sheet, then fixes contrast, outlines and missing details with small targeted ops.
Agents 2–4 run in parallel on different elements. Call `modelkit_state` to see the names. Never repaint another role's elements without a reason.

## Example
```
name lantern
density 2
palette iron #141218 #2b2833 #4a4656 #77738a #b4b0c8
ramp glow #f0a030 n=6
el cage 4 0 4 12 10 12
el cap 3 10 3 13 12 13
fill cage,cap iron.2
noise cage,cap iron amt=0.3
stripes cage.sides iron.0 w=1 gap=3 dir=v
gem cage.sides glow 2 4 12 12
shade cage,cap
bevel cap iron
outline cap.sides iron.0 edges=b
```
