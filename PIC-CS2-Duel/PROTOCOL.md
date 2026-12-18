# PIC18F4520 Pin Assignments and UART Protocol

Both blasters run the same [firmware](../gun.c). Each connects to the computer through a separate USB-to-TTL serial cable. The scoreboard identifies P1 and P2 by their assigned serial ports. Messages carry no player ID.

## Wiring for One Blaster

| Component | PIC18F4520 pins | Wiring |
| --- | --- | --- |
| Reset and fire buttons | RB0 (reset), RB2 (fire) | Use the internal pull-ups. Each button connects its pin to ground when pressed. |
| Infrared receiver | RB1 | Connect the receiver's active-low OUT pin to RB1. |
| Infrared transmitter | RC2 / CCP1 | Drive the transmitter circuit with a PWM carrier of approximately 37.74 kHz. |
| Health LEDs | RD4, RD5, RD7 | Connect a current-limiting resistor in series with each LED. A high output turns the LED on. |
| Buzzer | RD6 | A high output activates the buzzer. |
| UART | RC6 (TX), RC7 (RX) | Connect RC6 to the cable's RX line and RC7 to its TX line. Connect the cable and board to a common ground. |

## Serial Communication

Both ports default to **9600 baud, 8N1** with no flow control. Each command or report is a line of ASCII text ending in LF (`0x0A`). The scoreboard buffers each port separately and parses a line only when it receives the terminator.

### Commands from the Scoreboard

| Command | Firmware response |
| --- | --- |
| `GET_HP` | In standby, send `READY` followed by `HP:n`. During a match, send only `HP:n`. |
| `START` | Enable firing and hit detection, then report `HP:n`. Repeated commands do not restore health. |
| `RESET` | Stop firing, restore full health, then send `RESET`, `HP:3`, and `READY` in that order. Pressing the reset button on RB0 triggers the same sequence. |

### Reports from the Blaster

| Report | Scoreboard behavior |
| --- | --- |
| `READY` | Mark the blaster as ready. Enable character selection once both blasters are ready and at full health. |
| `FIRE` | The blaster has started transmitting. The scoreboard logs this as an unknown message and leaves health unchanged. |
| `HIT` | Play the hit effects and wait for the health report. |
| `HP:n` | Set the player's health to `n` (0–3). If both players report `HP:0` within 250 ms of each other, declare a draw. |
| `DEAD` | If `HP:0` is still missing after 250 ms, send `GET_HP` to check the player's health. |
| `RESET` | Record the reset acknowledgment. If a player presses the reset button during a match, send `RESET` to the other blaster as well. |

For example, when P1 lands the first hit on P2, the scoreboard receives `FIRE` on P1's port and then `HIT` followed by `HP:2` on P2's port. A duplicate `HP:2` report leaves P2 at 2 HP.

### Reconnecting During a Match

Reconnect the blaster and click **RESET MATCH**. The scoreboard waits for both blasters to acknowledge the reset and report full health and readiness. If either blaster fails to complete this sequence within three seconds, the scoreboard prompts you to retry.
