# 911 GT3 RS

A Porsche 911 GT3 RS in 3D that you can walk around, sit in and drive. Next.js, three.js, no game engine and no sound files: the engine is worked out in code.

```bash
npm install
npm run dev     # http://localhost:3000
npm test        # the driving physics
npm run build
```

## Controls

| | |
| --- | --- |
| W or ↑ | Accelerate (starts the engine and shuts the doors) |
| S or ↓ | Brake. Held on once the car stands: reverse, and the view turns to the back until it goes forward again |
| Space | Brake only |
| P | Park |
| D | Drive (while in P; after that it steers) |
| M | Manual on or off |
| F and C, or . and , | Gear up and gear down |
| A and D, or ← and → | Steer |
| E | Engine on or off |
| H | Horn |
| L | Headlights |
| Z and X | Left and right turn signal |
| B and N | Music on or off, next song |
| Esc | Look away from the screen, back at the road |
| V | Driver's seat, or outside |
| Drag | Look around; on the steering wheel, turn it |
| Scroll | Sit down, or step out |

To drive off: press D (it starts the engine too), then W. The gearbox is modelled on Porsche's PDK: P goes in only when the car stands, M holds the gear at the limiter, and a gear that would over-rev the engine is refused. A gear changed by hand in D stays for six seconds. Simpler than the real one: no N, no brake needed to leave P, no creeping, and S finds reverse by itself.

The gear lever can be dragged, and the paddles, the doors, the bonnet (the boot of a 911 is under it), the engine lid at the back, the start button and the switches in the cabin are clicked on the car itself. Touch screens get pedals.

Click the screen in the middle to lean in to it. It has a map, music, the lights and doors of the car, and a trip computer. The map is a dummy. The music is real: three songs of our own, played by a synthesizer in code, and any songs you add from your device, which never leave it.

## Where things are

- `src/components/showroom.tsx`: the page around the car
- `src/scene/scene.ts`: puts everything together; camera, doors, switches, input
- `src/scene/drive.ts`: physics and the shape of the road. The car stays put and the road moves. Also the gearbox
- `src/scene/world.ts`: road, street lamps, trees
- `src/scene/shaders.ts`, `materials.ts`, `backdrop.ts`, `dash.ts`, `sound.ts`, `music.ts`: what they say
- `src/scene/bays.ts`: the boot and the engine, under the lids
- `src/scene/paints.ts`: the colours to choose from
- `scripts/build-car.mjs`: makes `public/car.glb` out of the original model in `rough/`

## Credits

Car model: "Porsche 911 Gt3 Rs" by [musiss](https://sketchfab.com/musiss) on Sketchfab, CC Attribution. Changed: made smaller, retextured, and split into parts that move.

A fan project, not made or endorsed by Porsche AG. Porsche and 911 GT3 RS are its trademarks.
