import numpy as np
from dataclasses import dataclass

# Steady-state sketch: one-chamber (parallel, mixing) vs two-chamber (series) TAH.
# The time-domain model with pump maps, compliances and balance control is cardianova_0d.py.

@dataclass
class OneChamberParams:
    # Outlet pressure follows the pump curve P = P_shutoff - slope * Qt. slope = 0 gives the old
    # fixed-pressure outlet, which lets the beds draw any flow (Qt = 45 L/min at P = 90 mmHg).
    P_shutoff_mmhg: float = 123.0        # cardianova_0d.py left pump at 2435 rpm
    pump_slope_mmhg_per_lpm: float = 10.5
    P_la_mmhg: float = 10.0
    P_ra_mmhg: float = 5.0
    R_p_mmhg_per_lpm: float = 2.0
    R_s_mmhg_per_lpm: float = 18.0
    C_pvO2: float = 0.20                 # mL O2 per mL blood leaving the lungs
    VO2_lpm: float = 0.25                # O2 consumption; sets venous O2 through Fick instead of a fixed C_vO2

@dataclass
class TwoChamberParams:
    Q_r0_lpm: float = 5.0
    Q_l0_lpm: float = 5.1
    Q_bronch_lpm: float = 0.1            # aorta -> bronchial vessels -> pulmonary veins: why Q_l0 must exceed Q_r0
    kx_lpm_per_mm: float = 0.8
    x_mm: float = 0.0                    # axial shift; x > 0 closes the right aperture (CardiaNova-3.pdf Eq. 236)
    C_pv_ml_per_mmhg: float = 25.0
    C_sv_ml_per_mmhg: float = 90.0

class OneChamberModel:
    def __init__(self, p: OneChamberParams):
        self.p = p

    def outlet_pressure(self):
        # Both beds drain the same outlet: P = P_shutoff - slope * ((P - P_la)/R_p + (P - P_ra)/R_s)
        p = self.p
        gp, gs = 1.0 / p.R_p_mmhg_per_lpm, 1.0 / p.R_s_mmhg_per_lpm
        s = p.pump_slope_mmhg_per_lpm
        return (p.P_shutoff_mmhg + s * (gp * p.P_la_mmhg + gs * p.P_ra_mmhg)) / (1.0 + s * (gp + gs))

    def flows(self):
        P = self.outlet_pressure()
        qp = max((P - self.p.P_la_mmhg) / self.p.R_p_mmhg_per_lpm, 0.0)
        qs = max((P - self.p.P_ra_mmhg) / self.p.R_s_mmhg_per_lpm, 0.0)
        return qp, qs, qp + qs

    def arterial_o2_content(self):
        # Mixing Qt*CaO2 = Qp*CpvO2 + Qs*CvO2 closed with Fick VO2 = Qs*(CaO2 - CvO2) gives CaO2 = CpvO2 - VO2/Qp
        qp, _, _ = self.flows()
        return 0.0 if qp <= 0 else max(self.p.C_pvO2 - self.p.VO2_lpm / qp, 0.0)

    def venous_o2_content(self):
        # Negative means delivery cannot cover consumption: the patient is in shock
        _, qs, _ = self.flows()
        return -np.inf if qs <= 0 else self.arterial_o2_content() - self.p.VO2_lpm / qs

    def oxygen_delivery_proxy(self):
        _, qs, _ = self.flows()
        return qs * self.arterial_o2_content()

    def summary(self):
        qp, qs, qt = self.flows()
        return {
            'model': 'one_chamber',
            'P_outlet_mmHg': self.outlet_pressure(),
            'Qp_Lpm': qp,
            'Qs_Lpm': qs,
            'Qt_Lpm': qt,
            'Qp_Qs': np.inf if qs == 0 else qp / qs,
            'CaO2': self.arterial_o2_content(),
            'CvO2': self.venous_o2_content(),
            'DO2_proxy': self.oxygen_delivery_proxy(),
        }

class TwoChamberModel:
    def __init__(self, p: TwoChamberParams):
        self.p = p

    def flows(self):
        qr = max(self.p.Q_r0_lpm - self.p.kx_lpm_per_mm * self.p.x_mm, 0.0)
        ql = max(self.p.Q_l0_lpm + self.p.kx_lpm_per_mm * self.p.x_mm, 0.0)
        return qr, ql

    def volume_shift_rates(self):
        # The pulmonary veins also receive the bronchial flow that left the aorta through the left pump
        qr, ql = self.flows()
        into_pulmonary = qr + self.p.Q_bronch_lpm - ql
        return into_pulmonary, -into_pulmonary

    def atrial_pressure_shift_rates(self):
        # Volume rates are in L/min and compliances in mL/mmHg, so convert to mL/min first
        dVp_dt, dVsv_dt = self.volume_shift_rates()
        return 1000.0 * dVp_dt / self.p.C_pv_ml_per_mmhg, 1000.0 * dVsv_dt / self.p.C_sv_ml_per_mmhg

    def oxygen_delivery_proxy(self, CaO2=0.20):
        _, ql = self.flows()
        return ql * CaO2

    def summary(self):
        qr, ql = self.flows()
        dVp_dt, dVsv_dt = self.volume_shift_rates()
        dPla_dt, dPra_dt = self.atrial_pressure_shift_rates()
        return {
            'model': 'two_chamber',
            'Qr_Lpm': qr,
            'Ql_Lpm': ql,
            'mismatch_Lpm': qr - ql,
            'dVp_dt_Lpm': dVp_dt,
            'dVsv_dt_Lpm': dVsv_dt,
            'dPla_dt_mmhg_per_min': dPla_dt,
            'dPra_dt_mmhg_per_min': dPra_dt,
            'DO2_proxy': self.oxygen_delivery_proxy(),
        }

def print_block(title, data):
    print(f'\n=== {title} ===')
    for k, v in data.items():
        if isinstance(v, float):
            print(f'{k:24s}: {v: .4f}')
        else:
            print(f'{k:24s}: {v}')

def demo():
    print_block('One-chamber, fixed 90 mmHg outlet (old assumption)',
                OneChamberModel(OneChamberParams(P_shutoff_mmhg=90.0, pump_slope_mmhg_per_lpm=0.0)).summary())
    print_block('One-chamber baseline', OneChamberModel(OneChamberParams()).summary())
    print_block('One-chamber low pulmonary resistance', OneChamberModel(OneChamberParams(R_p_mmhg_per_lpm=1.2)).summary())
    print_block('Two-chamber baseline', TwoChamberModel(TwoChamberParams()).summary())
    print_block('Two-chamber right overpumps', TwoChamberModel(TwoChamberParams(Q_r0_lpm=5.6, Q_l0_lpm=5.0)).summary())
    print_block('Two-chamber left overpumps', TwoChamberModel(TwoChamberParams(Q_r0_lpm=4.8, Q_l0_lpm=5.4)).summary())

def plot():
    # Saves tah_model_compare.png next to this file and opens it in a window (close it to finish)
    import matplotlib.pyplot as plt
    from pathlib import Path

    muted = '#898781'
    fig, (ax1, ax2) = plt.subplots(1, 2, figsize=(11, 4.2))

    # One chamber vs two: O2 delivered to the body as pulmonary resistance changes
    r_p = np.linspace(0.5, 8.0, 76)
    old = [OneChamberModel(OneChamberParams(P_shutoff_mmhg=90.0, pump_slope_mmhg_per_lpm=0.0,
                                            R_p_mmhg_per_lpm=r)).oxygen_delivery_proxy() for r in r_p]
    new = [OneChamberModel(OneChamberParams(R_p_mmhg_per_lpm=r)).oxygen_delivery_proxy() for r in r_p]
    ax1.plot(r_p, old, color='#eb6834', lw=2, label='One chamber, fixed 90 mmHg outlet (old)')
    ax1.plot(r_p, new, color='#2a78d6', lw=2, label='One chamber, real pump curve')
    ax1.axhline(TwoChamberModel(TwoChamberParams()).oxygen_delivery_proxy(), color='#1baf7a', lw=2,
                label='Two chambers')
    vo2 = OneChamberParams().VO2_lpm
    ax1.axhline(vo2, color=muted, lw=0.8)
    ax1.text(r_p[-1], vo2, 'O2 consumption', ha='right', va='bottom', fontsize=8, color=muted)
    ax1.set(xlabel='Pulmonary resistance R_p (mmHg per L/min)', ylabel='O2 delivered to the body (L/min)',
            title='One chamber vs two: O2 delivery', ylim=(0, 1.2))
    ax1.legend(loc='center right', frameon=False, fontsize=8)

    # Two chambers with the flows held fixed: how fast LAP drifts (worst case, no pump self-correction)
    lap0, t = 8.0, np.linspace(0, 60, 241)
    cases = [('Balanced: R 5.0, L 5.1 L/min', TwoChamberParams(), '#2a78d6'),
             ('Right overpumps: R 5.6, L 5.0', TwoChamberParams(Q_r0_lpm=5.6, Q_l0_lpm=5.0), '#eb6834'),
             ('Left overpumps: R 4.8, L 5.4', TwoChamberParams(Q_r0_lpm=4.8, Q_l0_lpm=5.4), '#1baf7a')]
    for label, p, color in cases:
        rate = TwoChamberModel(p).atrial_pressure_shift_rates()[0] / 60.0    # mmHg per second
        ax2.plot(t, lap0 + rate * t, color=color, lw=2, label=label)
        for limit in (20.0, 1.0):
            t_hit = (limit - lap0) / rate if rate else -1.0
            if 0 < t_hit <= t[-1]:
                ax2.plot(t_hit, limit, 'o', color=color, ms=7, mec='white', mew=1.5, zorder=3)
                ax2.annotate(f'{t_hit:.0f} s', (t_hit, limit), xytext=(7, 4), textcoords='offset points',
                             fontsize=8)
    for limit, name in ((20.0, 'congestion'), (1.0, 'suction')):
        ax2.axhline(limit, color=muted, lw=0.8)
        ax2.text(t[-1], limit, name, ha='right', va='bottom', fontsize=8, color=muted)
    ax2.set(xlabel='Time (s)', ylabel='LAP (mmHg)', title='Two chambers: LAP drift if flows stay fixed',
            xlim=(0, t[-1]), ylim=(0, 36))
    ax2.legend(loc='upper left', frameon=False, fontsize=8)

    for ax in (ax1, ax2):
        ax.grid(color='#e1e0d9', lw=0.7)
        ax.spines[['top', 'right']].set_visible(False)
    fig.tight_layout()
    fig.savefig(Path(__file__).with_suffix('.png'), dpi=150)
    plt.show()

if __name__ == '__main__':
    demo()
    plot()
