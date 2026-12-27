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
| S, ↓ or space | Brake |
| F and C | Gear up and gear down. Outside D: the lever one notch back, or forward (P, R, N, D) |
| R | Push the lever forward, also out of D |
| M | Tip the lever over to manual, or back. There, pulling it is a gear up and pushing it a gear down |
| , and . | Left paddle (gear down) and right paddle (gear up) |
| P | Park |
| A and D, or ← and → | Steer |
| E | Engine on or off |
| H | Horn |
| V | Driver's seat, or outside |
| Drag | Look around; on the steering wheel, turn it |
| Scroll | Sit down, or step out |

To drive off: start the engine, hold the brake, pull the lever back to D, let go of the brake. The gearbox works like Porsche's PDK. It leaves P and N only with a foot on the brake, takes R and P only when the car stands, creeps in D, holds the gear at the limiter in M, and refuses a gear that would over-rev the engine. A paddle pulled in D takes over for six seconds.

The gear lever can be dragged, and the paddles, the doors, the start button and the switches in the cabin are clicked on the car itself. Touch screens get pedals.

## Where things are

- `src/components/showroom.tsx`: the page around the car
- `src/scene/scene.ts`: puts everything together; camera, doors, switches, input
- `src/scene/drive.ts`: physics and the shape of the road. The car stays put and the road moves. Also the gearbox
- `src/scene/world.ts`: road, street lamps, trees
- `src/scene/shaders.ts`, `materials.ts`, `backdrop.ts`, `dash.ts`, `sound.ts`: what they say
- `src/scene/paints.ts`: the colours to choose from
- `scripts/build-car.mjs`: makes `public/car.glb` out of the original model in `rough/`

## Credits

Car model: "Porsche 911 Gt3 Rs" by [musiss](https://sketchfab.com/musiss) on Sketchfab, CC Attribution. Changed: made smaller, retextured, and split into parts that move.

A fan project, not made or endorsed by Porsche AG. Porsche and 911 GT3 RS are its trademarks.
