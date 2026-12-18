# PIC18F4520 Two-Player Infrared Duel

Two players face off with handheld infrared blasters powered by PIC18F4520 microcontrollers. Three LEDs on each blaster show the player's remaining health. A shared browser scoreboard displays both characters, live health totals, and the result of each round.

## Description

Each player picks one of five characters and starts with **3 HP** after a three-second countdown. Each shot sends five bursts of infrared light. When the opposing blaster detects two valid pulses, it deducts **1 HP** and turns off one LED. It then briefly ignores incoming signals to avoid counting the same shot twice.

Both blasters run the same [C firmware](gun.c). Each blaster tracks its own health and uses different beep lengths to signal a shot, a hit, or elimination.

The [scoreboard](PIC-CS2-Duel/) reads health updates from both blasters through the Web Serial API. The first player to reduce their opponent's health to zero wins. If the scoreboard receives both zero-health reports within **250 ms** of each other, the round ends in a draw.

### Circuit Diagram

Both blasters use the circuit shown below. Connect each blaster to the computer with its own USB-to-TTL serial cable.

[![Wiring diagram for one PIC18F4520 blaster showing the PICkit 4, infrared transmitter and receiver, fire and reset buttons, health LEDs, buzzer, and UART connections](docs/images/pic18f4520-circuit.png)](docs/images/pic18f4520-circuit.png)

[View full-size diagram](docs/images/pic18f4520-circuit.png) · [Pin assignments and UART protocol](PIC-CS2-Duel/PROTOCOL.md)

## Getting Started

### Dependencies

- **Both modes** require Node.js 20 or later and a desktop version of Chrome or Edge. Character portraits load over the internet.
- **Hardware mode** also requires two copies of the circuit above, two USB-to-TTL serial cables, the XC8 compiler, and a PICkit 4 programmer. You can try the scoreboard in **Simulation** mode without any hardware.

### Installing

Clone the repository and open the web app directory in Windows PowerShell. The local server uses only built-in Node.js modules, so no additional packages are needed.

```powershell
git clone https://github.com/victsai525/PIC_Dual_shooting_game.git
cd PIC_Dual_shooting_game/PIC-CS2-Duel
```

For hardware matches, compile [gun.c](gun.c) from the repository root with XC8 targeting the PIC18F4520. Flash the same firmware to both microcontrollers.

### Executing the Program

Start the local server from the `PIC-CS2-Duel` directory.

```powershell
npm.cmd run dev
```

Open [http://localhost:5173/](http://localhost:5173/) in Chrome or Edge.

1. **Choose a mode.** The scoreboard opens in **Simulation** mode. To use the blasters, switch to **Hardware**, click **CONNECT PORT** for each player, and select the corresponding COM port.
2. **Start a match.** Once both players are ready and at full health, choose a character for each player and click **START MATCH**. After the countdown, press the fire button on your blaster. In simulation, press `1` to register a hit on P1 or `2` to register a hit on P2.
3. **Play again.** Click **RESET MATCH** to restore both players to full health and return to character selection.

## Help

- **Can't start a match?** Make sure both players have selected a character. If the scoreboard shows `WAITING`, open **DEBUG PANEL** and verify that both ports are set to 9600 baud and have received `READY` and `HP:3`.
- **Lost a connection during a match?** Reconnect the blaster and click **RESET MATCH** to bring both devices back to standby.

## Authors

Group 10, 2026 Microprocessor Systems Final Project

## Version History

- [Web app v1.0.0](PIC-CS2-Duel/package.json) supports five characters, simulated matches, and hardware matches over two serial ports.

## License

The project does not specify a license for its source code. The Barlow Condensed font is distributed under the [SIL Open Font License 1.1](PIC-CS2-Duel/assets/Barlow-OFL.txt).

## Acknowledgments

- [Character portraits, font, and sound credits](PIC-CS2-Duel/assets/CREDITS.md)
- [README template by DomPizzie](https://gist.github.com/DomPizzie/7a5ff55ffa9081f2de27c315f5018afc)
