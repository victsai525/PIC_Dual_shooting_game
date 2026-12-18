#include <xc.h>
#include <stdint.h>
#include <string.h>

#pragma config OSC = INTIO67
#pragma config WDT = OFF
#pragma config LVP = OFF
#pragma config PBADEN = OFF

#define _XTAL_FREQ 8000000UL

// Pin Definition

#define RESET_BUTTON PORTBbits.RB0
#define IR_INPUT     PORTBbits.RB1
#define FIRE_BUTTON  PORTBbits.RB2

#define BUZZER LATDbits.LATD6

// Timer0 tick = 128 us

#define FIRE_TIME     414
#define HIT_TIME      781
#define DEATH_TIME    15625
#define QUIET_TIME    1563
#define DEBOUNCE_TIME 157
#define READY_TIME    7813

#define MIN_PULSE    1
#define MAX_PULSE    23
#define MIN_INTERVAL 24
#define MAX_INTERVAL 625

#define BURST_TIME  5
#define GAP_TIME    78
#define BURST_COUNT 5

// Game State

uint8_t hp = 3;
uint8_t game_started = 0;

uint16_t buzzer_timer = 0;
uint16_t ready_timer = 0;

// IR Receiver

uint16_t quiet_timer = QUIET_TIME;

uint8_t low_ticks = 0;
uint8_t confirmed = 0;
uint16_t confirm_timer = 0;

// IR Transmitter

uint8_t transmitting = 0;
uint8_t burst_on = 0;
uint8_t bursts_left = 0;
uint16_t tx_timer = 0;

// Button State

uint8_t fire_pressed = 0;
uint8_t reset_pressed = 0;

uint16_t fire_count = 0;
uint16_t reset_count = 0;

// UART Buffer

#define RX_SIZE 16
#define TX_SIZE 128

char rx_buffer[RX_SIZE];

uint8_t rx_idx = 0;
uint8_t rx_overflow = 0;

char tx_buffer[TX_SIZE];

uint8_t tx_head = 0;
uint8_t tx_tail = 0;

// UART Initialization

void UART_init(void) {
    TRISCbits.TRISC6 = 1;
    TRISCbits.TRISC7 = 1;

    // 9600 baud, Fosc = 8 MHz
    BAUDCON = 0x00;

    SPBRGH = 0;
    SPBRG = 51;

    // TXEN = 1, BRGH = 1
    TXSTA = 0x24;

    // SPEN = 1, CREN = 1
    RCSTA = 0x90;

    PIE1bits.TXIE = 0;
    PIE1bits.RCIE = 0;
}

// UART Non-blocking Transmission

void UART_print(const char *str) {
    uint8_t free_space;

    free_space = (tx_tail - tx_head - 1) & (TX_SIZE - 1);

    // Do not send an incomplete message
    if (strlen(str) > free_space) {
        return;
    }

    while (*str != '\0') {
        tx_buffer[tx_head] = *str++;

        tx_head = (tx_head + 1) & (TX_SIZE - 1);
    }
}

void UART_update_tx(void) {
    if (tx_head != tx_tail && PIR1bits.TXIF) {
        TXREG = tx_buffer[tx_tail];

        tx_tail = (tx_tail + 1) & (TX_SIZE - 1);
    }
}

void UART_send_hp(void) {
    char message[] = "HP:3\n";

    message[3] = '0' + hp;

    UART_print(message);
}

// PWM

void set_pwm(uint8_t duty) {
    CCPR1L = duty >> 2;

    CCP1CON = (CCP1CON & 0xCF) | ((duty & 0x03) << 4);
}

// System Initialization

void init(void) {
    OSCCON = 0x72;

    ADCON1 = 0x0F;
    CMCON = 0x07;

    TRISEbits.PSPMODE = 0;

    // Buttons and IR Receiver
    TRISBbits.TRISB0 = 1;
    TRISBbits.TRISB1 = 1;
    TRISBbits.TRISB2 = 1;

    INTCON2bits.RBPU = 0;

    // HP LEDs and Buzzer
    LATD = 0x00;
    TRISD = 0x0F;

    BUZZER = 0;

    // IR Transmitter
    LATCbits.LATC2 = 0;
    TRISCbits.TRISC2 = 0;

    // Timer2: 37.736 kHz PWM
    PR2 = 52;
    CCP1CON = 0x0C;

    set_pwm(0);

    TMR2 = 0;
    T2CON = 0x04;

    // Timer0: 128 us
    T0CON = 0x48;
    TMR0L = 0;

    INTCONbits.TMR0IE = 0;
    INTCONbits.TMR0IF = 0;
    INTCONbits.GIE = 0;

    UART_init();

    T0CON = 0xC8;
}

// HP LED

void display_hp(void) {
    LATDbits.LATD4 = (hp >= 1);
    LATDbits.LATD5 = (hp >= 2);
    LATDbits.LATD7 = (hp >= 3);
}

// IR Receiver Reset

void clear_ir(void) {
    low_ticks = 0;
    confirmed = 0;
    confirm_timer = 0;
}

// Stop Transmission

void stop_transmission(void) {
    set_pwm(0);

    transmitting = 0;
    burst_on = 0;
    bursts_left = 0;
    tx_timer = 0;

    // Prevent self-hit after firing
    quiet_timer = QUIET_TIME;

    clear_ir();
}

// Reset Game

void reset_game(void) {
    hp = 3;
    game_started = 0;

    stop_transmission();

    buzzer_timer = 0;
    ready_timer = 0;

    BUZZER = 0;

    display_hp();

    UART_print("RESET\n");
    UART_send_hp();
    UART_print("READY\n");
}

// Start Game

void start_game(void) {
    if (game_started || hp == 0) {
        UART_send_hp();
        return;
    }

    game_started = 1;

    clear_ir();

    UART_send_hp();
}

// Take Damage

void take_damage(void) {
    if (hp == 0 || game_started == 0) {
        return;
    }

    hp--;

    display_hp();

    UART_print("HIT\n");
    UART_send_hp();

    if (hp == 0) {
        buzzer_timer = DEATH_TIME;

        UART_print("DEAD\n");
    } else{
        buzzer_timer = HIT_TIME;
    }

    BUZZER = 1;
}

// Buzzer

void update_buzzer(void) {
    if (buzzer_timer > 0) {
        buzzer_timer--;

        if (buzzer_timer == 0) {
            BUZZER = 0;
        }
    }
}

// Start IR Transmission

void start_transmission(void) {
    if (hp == 0 || transmitting || game_started == 0) {
        return;
    }

    // Disable own receiver processing
    transmitting = 1;

    clear_ir();

    bursts_left = BURST_COUNT;
    burst_on = 1;
    tx_timer = BURST_TIME;

    set_pwm(106);

    BUZZER = 1;
    buzzer_timer = FIRE_TIME;

    // Notify localhost
    UART_print("FIRE\n");
}

// Update IR Transmission

void update_transmission(void) {
    if (transmitting == 0) {
        return;
    }

    if (tx_timer > 0) {
        tx_timer--;

        if (tx_timer > 0) {
            return;
        }
    }

    if (burst_on) {
        set_pwm(0);

        burst_on = 0;
        bursts_left--;

        if (bursts_left == 0) {
            stop_transmission();
        } else{
            tx_timer = GAP_TIME;
        }
    } else{
        set_pwm(106);

        burst_on = 1;
        tx_timer = BURST_TIME;
    }
}

// IR Receiver

void check_ir(void) {
    // Protection 1:
    // Ignore own transmission
    if (transmitting) {
        clear_ir();
        return;
    }

    // Protection 2:
    // Wait until IR signal is quiet
    if (quiet_timer > 0) {
        if (IR_INPUT == 0) {
            quiet_timer = QUIET_TIME;
        } else{
            quiet_timer--;
        }

        clear_ir();
        return;
    }

    if (hp == 0 || game_started == 0) {
        clear_ir();
        return;
    }

    // Confirmation timeout
    if (confirmed) {
        confirm_timer++;

        if (confirm_timer > MAX_INTERVAL) {
            confirmed = 0;
            confirm_timer = 0;
        }
    }

    // Measure active-low pulse
    if (IR_INPUT == 0) {
        if (low_ticks < MAX_PULSE + 1) {
            low_ticks++;
        }
    } else{
        // Protection 3:
        // Confirm two valid IR pulses
        if (low_ticks >= MIN_PULSE && low_ticks <= MAX_PULSE) {
            if (confirmed == 0) {
                confirmed = 1;
                confirm_timer = 0;
            } else if (confirm_timer >= MIN_INTERVAL && confirm_timer <= MAX_INTERVAL) {
                take_damage();

                quiet_timer = QUIET_TIME;

                clear_ir();
            }
        }

        low_ticks = 0;
    }
}

// Button Debounce

uint8_t button_update(uint8_t input, uint8_t *pressed, uint16_t *count) {
    uint8_t current = (input == 0);

    if (current == *pressed) {
        *count = 0;

        return 0;
    }

    (*count)++;

    if (*count >= DEBOUNCE_TIME) {
        *pressed = current;
        *count = 0;

        return current;
    }

    return 0;
}

// Fire Button

void check_fire_button(void) {
    if (button_update(FIRE_BUTTON, &fire_pressed, &fire_count)) {
        start_transmission();
    }
}

// Reset Button

void check_reset_button(void) {
    if (button_update(RESET_BUTTON, &reset_pressed, &reset_count)) {
        reset_game();
    }
}

// UART Command Processing

void UART_command(void) {
    if (strcmp(rx_buffer, "START") == 0) {
        start_game();
    } else if (strcmp(rx_buffer, "RESET") == 0) {
        reset_game();
    } else if (strcmp(rx_buffer, "GET_HP") == 0) {
        if (game_started == 0) {
            UART_print("READY\n");
        }

        UART_send_hp();
    }
}

// UART Receive

void UART_receive(void) {
    char data;
    uint8_t framing_error;

    // Recover from overrun error
    if (RCSTAbits.OERR) {
        RCSTAbits.CREN = 0;
        RCSTAbits.CREN = 1;

        rx_idx = 0;
        rx_overflow = 1;
    }

    if (!PIR1bits.RCIF) {
        return;
    }

    framing_error = RCSTAbits.FERR;

    data = RCREG;

    if (framing_error) {
        rx_idx = 0;
        rx_overflow = 1;

        return;
    }

    // Support both CR and LF
    if (data == '\n' || data == '\r') {
        if (rx_idx > 0 && !rx_overflow) {
            rx_buffer[rx_idx] = '\0';

            UART_command();
        }

        rx_idx = 0;
        rx_overflow = 0;
    } else if (!rx_overflow) {
        if (rx_idx < RX_SIZE - 1) {
            rx_buffer[rx_idx++] = data;
        } else{
            rx_overflow = 1;
        }
    }
}

// READY Heartbeat

void update_ready(void) {
    if (game_started == 0) {
        ready_timer++;

        if (ready_timer >= READY_TIME) {
            ready_timer = 0;

            UART_print("READY\n");
        }
    } else{
        ready_timer = 0;
    }
}

// Main

void main(void) {
    init();

    display_hp();

    UART_print("READY\n");
    UART_send_hp();

    while (1) {
        // 128 us system tick
        if (INTCONbits.TMR0IF) {
            INTCONbits.TMR0IF = 0;

            check_reset_button();

            update_buzzer();
            update_transmission();

            check_fire_button();
            check_ir();

            update_ready();
        }

        // Non-blocking UART
        UART_receive();
        UART_update_tx();
    }
}