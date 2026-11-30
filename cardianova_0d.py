#!/usr/bin/env python3
"""CardiaNova 0D model: a rotary total artificial heart (two centrifugal pumps) in a closed-loop circulation.

Section and equation numbers refer to CardiaNova-3.pdf:
  §9    Euler pump head with losses (Eqs. 57-59)            -> Impeller
  §10   compliance / resistance compartments (Eqs. 60-65)   -> Circulation, Model.evaluate
  §11   left-right balance, speed feedback (Eqs. 68-71)     -> Balance.SPEED, Balance.SPEED_AS_PRINTED
  §18.2, §19.9  shared rotor vs independent rotors,
        axial self-balancing (Eqs. 235-236)                 -> Balance.AXIAL
  §15.7 validation scenarios                                -> SCENARIOS

Internal units: pressure mmHg, volume mL, flow mL/s, time s, speed rpm. Flows are reported in L/min.
Values marked PLACEHOLDER are plausible guesses. Replace them with bench or CFD data, above all the
measured pump maps of Eq. 96, before trusting any absolute number.

Not modelled yet: baroreflex (SVR and venous tone stay fixed), pulsatility and cannula inertance,
rotor dynamics beyond the quasi-static axial shift, and the thermal model of §18.8.

Run:  python cardianova_0d.py      prints the tables, saves figures/*.png and opens them in windows
"""
from __future__ import annotations

import math
from dataclasses import dataclass, replace
from enum import Enum
from pathlib import Path
from typing import Callable

import numpy as np
from scipy.integrate import solve_ivp

RHO = 1060.0                 # blood density, kg/m^3
PA_PER_MMHG = 133.322
LPM = 1000.0 / 60.0          # mL/s in 1 L/min
WU = 60.0 / 1000.0           # mmHg*s/mL in 1 Wood unit (mmHg*min/L)
RAD_S_PER_RPM = 2.0 * math.pi / 60.0

W_PER_MMHG_ML_S = PA_PER_MMHG * 1e-6   # hydraulic power: mmHg * mL/s -> W

LAP_CONGESTION = 20.0        # mmHg, rough pulmonary-oedema threshold used for plots and metrics
RAP_CONGESTION = 15.0        # mmHg, rough systemic venous congestion threshold


@dataclass(frozen=True)
class Impeller:
    """Pump map dP = a*w^2 - b*w*Q - k*Q*|Q|, from Eqs. 57-59 plus the outlet velocity triangle.

    With no inlet swirl, Eq. 57 is dP_ideal = rho*U2*Vt2 with U2 = w*r2 and
    Vt2 = slip*U2 - Q*cot(beta2) / (2*pi*r2*b2). eta_hyd scales it (Eq. 59) and k lumps the
    leakage, recirculation and friction losses. Once a measured map exists (Eq. 96), fit
    a, b and k to it and drop the geometry.
    """
    r2_mm: float = 20.0                # PLACEHOLDER outlet radius
    b2_mm: float = 2.0                 # PLACEHOLDER outlet blade height
    beta2_deg: float = 30.0            # PLACEHOLDER outlet blade angle, measured from tangential
    slip: float = 0.85
    eta_hyd: float = 0.70
    k_loss_lpm2: float = 0.68          # PLACEHOLDER mmHg per (L/min)^2
    reverse_loss_factor: float = 4.0   # PLACEHOLDER extra loss for backflow through the impeller

    @property
    def a(self) -> float:  # mmHg / (rad/s)^2
        return self.eta_hyd * RHO * self.slip * (self.r2_mm / 1e3) ** 2 / PA_PER_MMHG

    @property
    def b(self) -> float:  # mmHg / ((rad/s) * (mL/s))
        cot_beta2 = 1.0 / math.tan(math.radians(self.beta2_deg))
        return self.eta_hyd * RHO * cot_beta2 / (2 * math.pi * self.b2_mm / 1e3) * 1e-6 / PA_PER_MMHG

    @property
    def k(self) -> float:  # mmHg / (mL/s)^2
        return self.k_loss_lpm2 / LPM ** 2

    def flow(self, dp_system: float, rpm: float, r_series: float, a_scale: float = 1.0) -> float:
        """Flow (mL/s) at which the head equals dp_system + r_series*Q.

        The head falls monotonically with Q, so the root is unique; negative means backflow.
        """
        w = rpm * RAD_S_PER_RPM
        h0 = a_scale * self.a * w * w - dp_system
        lin = self.b * w + r_series
        k = self.k if h0 >= 0 else self.k * self.reverse_loss_factor
        return math.copysign(2 * abs(h0) / (lin + math.sqrt(lin * lin + 4 * k * abs(h0))), h0)


@dataclass(frozen=True)
class Circulation:
    """Four compliant compartments (Eqs. 60-62) joined by resistances (Eqs. 63-65)."""
    R_sys_wu: float = 18.0       # from tah_model_compare.py
    R_pul_wu: float = 2.0        # from tah_model_compare.py
    R_bronch_wu: float = 870.0   # aorta -> bronchial vessels -> pulmonary veins, ~0.1 L/min at baseline
    C_sa: float = 1.5            # mL/mmHg, systemic arteries
    C_sv: float = 90.0           # systemic veins + RA (tah_model_compare.py)
    C_pa: float = 4.0            # pulmonary arteries
    C_pv: float = 25.0           # pulmonary veins + LA (tah_model_compare.py)
    V0_sa: float = 600.0         # unstressed volumes, mL
    V0_sv: float = 3175.0
    V0_pa: float = 60.0
    V0_pv: float = 300.0
    V_total: float = 5000.0
    R_cannula: float = 0.02      # mmHg*s/mL, inflow + outflow graft of each pump
    P_suction: float = 1.0       # mmHg: below this the atrium starts to collapse onto the inflow
    suction_slope: float = 3.5   # inflow resistance added per mmHg below P_suction (Simaan et al. 2009 form)

    def suction_resistance(self, p_inlet: float) -> float:
        return self.suction_slope * max(0.0, self.P_suction - p_inlet)


class Balance(Enum):
    NONE = "Fixed speed, pump curves only"
    AXIAL = "Shared rotor + axial self-balancing"
    SPEED = "Independent rotors + LAP feedback"
    SPEED_AS_PRINTED = "Independent rotors + Eq. 71 as printed"
    PI = "Independent rotors + PI on LAP with suction guard"


@dataclass(frozen=True)
class Device:
    left: Impeller
    right: Impeller
    rpm0: float                       # trimmed baseline speed of both impellers
    balance: Balance = Balance.NONE
    tau_speed_s: float = 2.0          # speed response to commands, also the coast-down on power loss
    # Axial self-balancing, Eqs. 235-236: x = G_x*(P_la - P_ra - dP_atrial0), clipped to +/- x_max.
    # As x rises the right aperture closes, scaling the right head coefficient by (1 - kappa*x).
    G_x_mm_per_mmhg: float = 0.10     # PLACEHOLDER: CFD axial force per mmHg divided by bearing stiffness
    x_max_mm: float = 0.5             # PLACEHOLDER axial travel
    kappa_per_mm: float = 0.0         # set by build() from kx_lpm_per_mm in tah_model_compare.py
    dP_atrial0: float = 0.0           # set by build() so that x = 0 at baseline
    # Speed feedback on the left rotor, Eq. 71
    K_bal_rpm_per_mmhg: float = 40.0
    lap_target: float = 8.0
    printed_target: float = 0.0       # Eq. 71 setpoint as printed; build() gives it its best case, baseline RAP
    rpm_min: float = 1200.0
    rpm_max: float = 3600.0
    # PI variant (idea 10): integral action on the LAP error, anti-windup at the speed limits, and a
    # suction guard that slows the left rotor when the true LAP (read from pump signals, not the LAP
    # sensor) drops below P_guard, freezing the integrator meanwhile.
    Ki_rpm_per_mmhg_s: float = 4.0    # PLACEHOLDER, tuned in cardianova_lab.py
    P_guard: float = 3.0
    K_guard_rpm_per_mmhg: float = 150.0
    # Monitoring signals (ideas 8 and 14). PLACEHOLDERS until bench data exist.
    eta_total: float = 0.30           # hydraulic power / motor power
    P_fixed_w: float = 2.0            # bearing, electronics and drag at baseline speed
    deposit_head_loss: float = 0.35   # fraction of left head lost at full deposit
    deposit_power_w: float = 3.0      # extra drag power at full deposit
    vib0_um: float = 2.0              # rotor orbit amplitude at baseline speed
    deposit_vib_um: float = 6.0       # extra orbit from the imbalance of a full deposit


def _const(value):
    return lambda t: value


def _step(t0, before, after):
    return lambda t: after if t >= t0 else before


@dataclass(frozen=True)
class Scenario:
    name: str
    t_end: float = 360.0
    svr_scale: Callable[[float], float] = _const(1.0)
    pvr_scale: Callable[[float], float] = _const(1.0)
    bleed_ml_s: Callable[[float], float] = _const(0.0)        # removed from the systemic veins
    speed_scale: Callable[[float], float] = _const(1.0)       # scales the commanded base speed
    powered: Callable[[float], bool] = _const(True)
    lap_sensor_offset: Callable[[float], float] = _const(0.0)
    deposit: Callable[[float], float] = _const(0.0)           # left-impeller deposit, 0 (clean) to 1 (full)
    dV_ml: float = 0.0                                        # added to the systemic veins at t = 0


@dataclass(frozen=True)
class Model:
    circ: Circulation
    dev: Device
    y0: tuple                         # baseline equilibrium: V_sa, V_sv, V_pa, V_pv, rpm_L, rpm_R, PI integral

    def evaluate(self, t: float, y, sc: Scenario) -> tuple[np.ndarray, dict]:
        c, d = self.circ, self.dev
        V_sa, V_sv, V_pa, V_pv, rpm_L, rpm_R, integ = y
        P_sa = (V_sa - c.V0_sa) / c.C_sa
        P_sv = (V_sv - c.V0_sv) / c.C_sv          # RAP
        P_pa = (V_pa - c.V0_pa) / c.C_pa
        P_pv = (V_pv - c.V0_pv) / c.C_pv          # LAP
        Q_sys = (P_sa - P_sv) / (c.R_sys_wu * WU * sc.svr_scale(t))
        Q_pul = (P_pa - P_pv) / (c.R_pul_wu * WU * sc.pvr_scale(t))
        Q_br = (P_sa - P_pv) / (c.R_bronch_wu * WU)

        x = 0.0
        if d.balance is Balance.AXIAL:
            x = min(d.x_max_mm, max(-d.x_max_mm, d.G_x_mm_per_mmhg * (P_pv - P_sv - d.dP_atrial0)))
        dep = sc.deposit(t)
        Q_L = d.left.flow(P_sa - P_pv, rpm_L, c.R_cannula + c.suction_resistance(P_pv),
                          1.0 - d.deposit_head_loss * dep)
        Q_R = d.right.flow(P_pa - P_sv, rpm_R, c.R_cannula + c.suction_resistance(P_sv),
                           1.0 - d.kappa_per_mm * x)

        if sc.powered(t):
            cmd_R = cmd_L = d.rpm0 * sc.speed_scale(t)
            if d.balance is Balance.SPEED:              # Eq. 71 with the LAP error it was meant to use
                cmd_L += d.K_bal_rpm_per_mmhg * (P_pv + sc.lap_sensor_offset(t) - d.lap_target)
            elif d.balance is Balance.SPEED_AS_PRINTED:  # Eq. 71 verbatim: RAP drives the left speed
                cmd_L += d.K_bal_rpm_per_mmhg * (P_sv - d.printed_target)
            d_integ = 0.0
            if d.balance is Balance.PI:
                err = P_pv + sc.lap_sensor_offset(t) - d.lap_target
                cmd_L += (d.K_bal_rpm_per_mmhg * err + d.Ki_rpm_per_mmhg_s * integ
                          - d.K_guard_rpm_per_mmhg * max(0.0, d.P_guard - P_pv))
                saturated = (cmd_L > d.rpm_max and err > 0) or (cmd_L < d.rpm_min and err < 0)
                d_integ = 0.0 if saturated or P_pv < d.P_guard else err
            cmd_L = min(d.rpm_max, max(d.rpm_min, cmd_L))
        else:
            cmd_L = cmd_R = 0.0
            d_integ = 0.0

        dy = np.array([
            Q_L - Q_sys - Q_br,
            Q_sys - Q_R - sc.bleed_ml_s(t),
            Q_R - Q_pul,
            Q_pul + Q_br - Q_L,
            (cmd_L - rpm_L) / d.tau_speed_s,
            (cmd_R - rpm_R) / d.tau_speed_s,
            d_integ,
        ])
        if sc.powered(t):
            hyd = max(0.0, (P_sa - P_pv) * Q_L) + max(0.0, (P_pa - P_sv) * Q_R)
            speed2 = ((rpm_L / d.rpm0) ** 2 + (rpm_R / d.rpm0) ** 2) / 2
            power = hyd * W_PER_MMHG_ML_S / d.eta_total + d.P_fixed_w * speed2 + d.deposit_power_w * dep
            vib = (d.vib0_um + d.deposit_vib_um * dep) * (rpm_L / d.rpm0) ** 2
        else:
            power = vib = 0.0
        obs = dict(MAP=P_sa, RAP=P_sv, PAP=P_pa, LAP=P_pv, CO=Q_sys / LPM, Q_L=Q_L / LPM,
                   Q_R=Q_R / LPM, x_mm=x, rpm_L=rpm_L, rpm_R=rpm_R, power_W=power, vib_um=vib)
        return dy, obs

    def simulate(self, sc: Scenario, dt: float = 0.25, max_step: float = 0.5) -> dict[str, np.ndarray]:
        y0 = np.array(self.y0, dtype=float)
        y0[1] += sc.dV_ml
        t_eval = np.linspace(0.0, sc.t_end, int(round(sc.t_end / dt)) + 1)
        sol = solve_ivp(lambda t, y: self.evaluate(t, y, sc)[0], (0.0, sc.t_end), y0, method="LSODA",
                        t_eval=t_eval, max_step=max_step, rtol=1e-7, atol=1e-6)
        if not sol.success:
            raise RuntimeError(f"{sc.name}: {sol.message}")
        rows = [self.evaluate(t, y, sc)[1] for t, y in zip(sol.t, sol.y.T)]
        out = {k: np.array([r[k] for r in rows]) for k in rows[0]}
        out["t"] = sol.t
        out["residual"] = np.abs(self.evaluate(sol.t[-1], sol.y[:, -1], sc)[0][:4]).max()
        return out

    def steady_state(self, sc: Scenario, t_settle: float = 2000.0) -> dict[str, float]:
        """End state after settling; NaN if it is still moving (no equilibrium within t_settle)."""
        r = self.simulate(replace(sc, t_end=t_settle), dt=t_settle / 4, max_step=np.inf)
        settled = r["residual"] < 1e-3
        return {k: (float(v[-1]) if settled else math.nan) for k, v in r.items() if k != "residual"}


def build(balance: Balance, circ: Circulation = Circulation(), left: Impeller = Impeller(),
          co_lpm: float = 5.0, lap: float = 8.0, kx_lpm_per_mm: float = 0.8, **device_kw) -> Model:
    """Trim the design point (CO, LAP) with both impellers at one speed.

    The right impeller keeps the left's blades but its outlet radius is shrunk until it delivers
    the same flow at the same speed against the much lower pulmonary load (§18.2: a shared rotor
    only works with asymmetric impellers). Total blood volume then fixes RAP.
    """
    q = co_lpm * LPM
    r_sys, r_pul, r_br = circ.R_sys_wu * WU, circ.R_pul_wu * WU, circ.R_bronch_wu * WU
    stressed = circ.V_total - (circ.V0_sa + circ.V0_sv + circ.V0_pa + circ.V0_pv)
    pap = lap + q * r_pul
    rap = (stressed - circ.C_sa * q * r_sys - circ.C_pa * pap - circ.C_pv * lap) / (circ.C_sa + circ.C_sv)
    map_ = rap + q * r_sys
    q_left = q + (map_ - lap) / r_br          # the left pump also carries the bronchial flow

    need = map_ - lap + circ.R_cannula * q_left + left.k * q_left ** 2
    w = (left.b * q_left + math.sqrt((left.b * q_left) ** 2 + 4 * left.a * need)) / (2 * left.a)
    a_right = (pap - rap + circ.R_cannula * q + left.b * w * q + left.k * q ** 2) / w ** 2
    right = replace(left, r2_mm=1e3 * math.sqrt(a_right * PA_PER_MMHG / (left.eta_hyd * RHO * left.slip)))

    # Match tah_model_compare.py's kx: L/min of right flow per mm of axial shift, at fixed pressures
    slope_right = right.b * w + 2 * right.k * q + circ.R_cannula
    kappa = kx_lpm_per_mm * LPM * slope_right / (right.a * w ** 2)

    dev = Device(left, right, rpm0=w / RAD_S_PER_RPM, balance=balance, kappa_per_mm=kappa,
                 dP_atrial0=lap - rap, lap_target=lap, printed_target=rap, **device_kw)
    y0 = (circ.V0_sa + circ.C_sa * map_, circ.V0_sv + circ.C_sv * rap, circ.V0_pa + circ.C_pa * pap,
          circ.V0_pv + circ.C_pv * lap, dev.rpm0, dev.rpm0, 0.0)
    return Model(circ, dev, y0)


def growth_rate(model: Model) -> float:
    """Largest real eigenvalue (1/s) of the dynamics linearised at baseline. Above 0, the balance runs away.

    V_sv is eliminated through volume conservation, which would otherwise add a spurious zero mode.
    The right rotor speed is held: it is open-loop here, so its own lag (-1/tau) is not a balance mode.
    For the PI strategy the integrator state is included.
    """
    sc, y0 = Scenario("baseline"), np.array(model.y0, dtype=float)
    idx = [0, 2, 3, 4] + ([6] if model.dev.balance is Balance.PI else [])

    def f(z):
        y = y0.copy()
        y[idx] = z
        y[1] = model.circ.V_total - y[0] - y[2] - y[3]
        return model.evaluate(0.0, y, sc)[0][idx]

    z0, h = y0[idx], 1e-3
    jac = np.column_stack([(f(z0 + h * e) - f(z0 - h * e)) / (2 * h) for e in np.eye(len(z0))])
    return float(np.linalg.eigvals(jac).real.max())


T0 = 60.0  # disturbance onset, s

SCENARIOS = [
    Scenario("Low preload: 500 mL bleed over 60 s",
             bleed_ml_s=lambda t: 500.0 / 60.0 if T0 <= t < T0 + 60 else 0.0),
    Scenario("High systemic afterload: SVR ×1.6", svr_scale=_step(T0, 1.0, 1.6)),
    Scenario("High pulmonary afterload: PVR ×3", pvr_scale=_step(T0, 1.0, 3.0)),
    Scenario("Speed transition: +10% speed", speed_scale=_step(T0, 1.0, 1.1)),
    Scenario("Sensor failure: LAP sensor reads +8 mmHg", lap_sensor_offset=_step(T0, 0.0, 8.0)),
    Scenario("Power loss: 20 s outage", powered=lambda t: not (T0 <= t < T0 + 20)),
]


def metrics(r: dict[str, np.ndarray], circ: Circulation) -> dict[str, float]:
    dt = r["t"][1] - r["t"][0]
    after = r["t"] >= T0
    return dict(
        LAP_max=r["LAP"].max(), LAP_min=r["LAP"].min(), RAP_max=r["RAP"].max(), RAP_min=r["RAP"].min(),
        CO_min=r["CO"][after].min(), CO_end=r["CO"][-1], LAP_end=r["LAP"][-1], RAP_end=r["RAP"][-1],
        suction_s=dt * np.count_nonzero((r["LAP"] < circ.P_suction) | (r["RAP"] < circ.P_suction)),
    )


# ---------------------------------------------------------------------------------------------- plots

INK, INK2, MUTED, GRID, AXIS, SURFACE = "#0b0b0b", "#52514e", "#898781", "#e1e0d9", "#c3c2b7", "#fcfcfb"
COLOR = {Balance.NONE: "#2a78d6", Balance.AXIAL: "#eb6834", Balance.SPEED: "#1baf7a",
         Balance.SPEED_AS_PRINTED: "#eda100"}
SHORT = {Balance.NONE: "Fixed speed", Balance.AXIAL: "Shared rotor + axial shift",
         Balance.SPEED: "Independent rotors + LAP feedback", Balance.SPEED_AS_PRINTED: "Eq. 71 as printed"}


def _style(ax, ylabel=None, xlabel=None):
    ax.set_facecolor(SURFACE)
    ax.grid(True, color=GRID, linewidth=0.7)
    ax.set_axisbelow(True)
    for side in ("top", "right"):
        ax.spines[side].set_visible(False)
    for side in ("left", "bottom"):
        ax.spines[side].set_color(AXIS)
    ax.tick_params(colors=MUTED, labelsize=8, length=0)
    if ylabel:
        ax.set_ylabel(ylabel, color=INK2, fontsize=8.5)
    if xlabel:
        ax.set_xlabel(xlabel, color=INK2, fontsize=8.5)


def _threshold(ax, y, label, curves, side=None):
    """Reference line, labelled at whichever end has no data just above the line (or at `side`)."""
    ax.axhline(y, color=MUTED, linewidth=0.8, zorder=1)
    x_lo, x_hi = ax.get_xlim()
    span = x_hi - x_lo

    def clear(lo, hi):
        return all(not np.any((xs >= lo) & (xs <= hi) & (ys >= y - 0.3) & (ys <= y + 3.0)) for xs, ys in curves)

    right = side == "right" if side else clear(x_hi - 0.15 * span, x_hi) or not clear(x_lo, x_lo + 0.15 * span)
    ax.annotate(label, (1.0 if right else 0.0, y), xycoords=("axes fraction", "data"),
                xytext=(-2 if right else 3, 2), textcoords="offset points",
                ha="right" if right else "left", va="bottom", fontsize=7, color=MUTED)


def _figure(nrows, ncols, size):
    import matplotlib.pyplot as plt
    plt.rcParams.update({"font.family": ["Helvetica Neue", "Helvetica", "Arial", "DejaVu Sans"]})
    fig, axes = plt.subplots(nrows, ncols, figsize=size, squeeze=False, facecolor=SURFACE)
    return plt, fig, axes


def _legend(fig, configs, y=0.985):
    from matplotlib.lines import Line2D
    handles = [Line2D([], [], color=COLOR[b], linewidth=2) for b in configs]
    fig.legend(handles, [SHORT[b] for b in configs], loc="upper center", ncol=len(configs), frameon=False,
               fontsize=8.5, labelcolor=INK, bbox_to_anchor=(0.5, y), handlelength=1.6)


def plot_scenarios(runs, configs, circ, path):
    columns = [("LAP", "LAP (mmHg)"), ("RAP", "RAP (mmHg)"), ("CO", "Systemic flow (L/min)")]
    plt, fig, axes = _figure(len(SCENARIOS), 3, (10.5, 2.0 * len(SCENARIOS) + 0.9))
    limits = {"LAP": (-1, 32), "RAP": (-1, 20), "CO": (0, 7.5)}
    for i, sc in enumerate(SCENARIOS):
        for j, (key, label) in enumerate(columns):
            ax = axes[i, j]
            _style(ax, ylabel=label, xlabel="Time (s)" if i == len(SCENARIOS) - 1 else None)
            curves = [(runs[sc.name][b]["t"], runs[sc.name][b][key]) for b in configs]
            for b, (t, v) in zip(configs, curves):
                ax.plot(t, np.clip(v, *limits[key]), color=COLOR[b], linewidth=1.6,
                        solid_capstyle="round", zorder=3)
            ax.set_ylim(*limits[key])
            ax.set_xlim(0, sc.t_end)
            ax.axvline(T0, color=AXIS, linewidth=0.8, zorder=1)
            # Labels go left, in the undisturbed stretch before T0 where every curve sits at baseline
            if key == "LAP":
                _threshold(ax, LAP_CONGESTION, "congestion", curves, side="left")
                _threshold(ax, circ.P_suction, "suction", curves, side="left")
            elif key == "RAP":
                _threshold(ax, RAP_CONGESTION, "congestion", curves, side="left")
                _threshold(ax, circ.P_suction, "suction", curves, side="left")
            if i < len(SCENARIOS) - 1:
                ax.tick_params(labelbottom=False)
        axes[i, 0].set_title(sc.name, loc="left", fontsize=9.5, color=INK, pad=4, x=0.0,
                             fontweight="semibold")
    _legend(fig, configs, y=0.995)
    fig.tight_layout(rect=(0, 0, 1, 0.975), h_pad=1.2)
    fig.savefig(path, dpi=150, facecolor=SURFACE)


def plot_sweeps(sweeps, configs, circ, path):
    rows = [("LAP", "LAP (mmHg)"), ("RAP", "RAP (mmHg)"), ("CO", "Systemic flow (L/min)")]
    plt, fig, axes = _figure(3, len(sweeps), (10.5, 7.2))
    for j, (xlabel, (xs, baseline, results)) in enumerate(sweeps.items()):
        for i, (key, label) in enumerate(rows):
            ax = axes[i, j]
            _style(ax, ylabel=label if j == 0 else None, xlabel=xlabel if i == 2 else None)
            curves = [(xs, np.array([r[key] for r in results[b]])) for b in configs]
            for b, (x, v) in zip(configs, curves):
                ax.plot(x, v, color=COLOR[b], linewidth=1.8, zorder=3, solid_capstyle="round")
            ax.axvline(baseline, color=AXIS, linewidth=0.8, zorder=1)
            ax.set_xlim(xs[0] - 0.03 * (xs[-1] - xs[0]), xs[-1] + 0.03 * (xs[-1] - xs[0]))
            if key == "LAP":
                ax.set_ylim(-1, 32)
                _threshold(ax, LAP_CONGESTION, "congestion", curves)
                _threshold(ax, circ.P_suction, "suction", curves)
            elif key == "RAP":
                ax.set_ylim(-1, 24)
                _threshold(ax, RAP_CONGESTION, "congestion", curves)
                _threshold(ax, circ.P_suction, "suction", curves)
            else:
                ax.set_ylim(0, 7.5)
            if i < 2:
                ax.tick_params(labelbottom=False)
    _legend(fig, configs, y=0.995)
    fig.tight_layout(rect=(0, 0, 1, 0.965))
    fig.savefig(path, dpi=150, facecolor=SURFACE)


def plot_eq71(gains, rates, traces, k_demo, path):
    plt, fig, axes = _figure(1, 2, (10.5, 3.4))
    ax = axes[0, 0]
    _style(ax, ylabel="Slowest-mode growth rate (1/s)", xlabel="K_bal (rpm per mmHg)")
    ax.axhline(0, color=AXIS, linewidth=0.8, zorder=1)
    for b in (Balance.SPEED, Balance.SPEED_AS_PRINTED):
        ax.plot(gains, rates[b], color=COLOR[b], linewidth=1.8, zorder=3)
        ax.annotate(SHORT[b], (gains[-1], rates[b][-1]), xytext=(-4, 6), textcoords="offset points",
                    ha="right", fontsize=8, color=INK2)
    ax.annotate("runs away", (gains[0], 0), xytext=(2, 4), textcoords="offset points", fontsize=7, color=MUTED)
    ax.annotate("settles", (gains[0], 0), xytext=(2, -11), textcoords="offset points", fontsize=7, color=MUTED)
    ax.set_title("Stability of the balance loop", loc="left", fontsize=9.5, color=INK, fontweight="semibold")

    ax = axes[0, 1]
    _style(ax, ylabel="LAP (mmHg)", xlabel="Time (s)")
    for b, r in traces.items():
        ax.plot(r["t"], np.clip(r["LAP"], -1, 32), color=COLOR[b], linewidth=1.8, zorder=3)
        ax.annotate(SHORT[b], (r["t"][-1], min(r["LAP"][-1], 31)), xytext=(-4, 5), textcoords="offset points",
                    ha="right", fontsize=8, color=INK2)
    ax.axvline(T0, color=AXIS, linewidth=0.8, zorder=1)
    ax.set_ylim(-1, 32)
    ax.set_xlim(0, r["t"][-1])
    curves = [(r["t"], r["LAP"]) for r in traces.values()]
    _threshold(ax, LAP_CONGESTION, "congestion", curves)
    _threshold(ax, 1.0, "suction", curves)
    ax.set_title(f"SVR +20% at t = {T0:.0f} s, K_bal = {k_demo:.0f} rpm/mmHg", loc="left", fontsize=9.5,
                 color=INK, fontweight="semibold")
    fig.tight_layout()
    fig.savefig(path, dpi=150, facecolor=SURFACE)


# ----------------------------------------------------------------------------------------------- main

def main(out_dir: Path = Path(__file__).resolve().parent / "figures") -> None:
    out_dir.mkdir(exist_ok=True)
    configs = [Balance.NONE, Balance.AXIAL, Balance.SPEED]
    models = {b: build(b) for b in configs + [Balance.SPEED_AS_PRINTED]}
    m0 = models[Balance.NONE]
    c, d = m0.circ, m0.dev
    base = m0.evaluate(0.0, m0.y0, Scenario("baseline"))
    assert np.abs(base[0][:4]).max() < 1e-9, "trim is not an equilibrium"
    o = base[1]
    print("Design point (both impellers at one speed)")
    print(f"  speed {d.rpm0:.0f} rpm   left r2 {d.left.r2_mm:.1f} mm   right r2 {d.right.r2_mm:.1f} mm   "
          f"kappa {d.kappa_per_mm:.3f}/mm")
    print(f"  MAP {o['MAP']:.1f}  PAP {o['PAP']:.1f}  LAP {o['LAP']:.1f}  RAP {o['RAP']:.1f} mmHg   "
          f"CO {o['CO']:.2f}  Q_L {o['Q_L']:.2f}  Q_R {o['Q_R']:.2f} L/min")
    for side, imp in (("left", d.left), ("right", d.right)):
        w = d.rpm0 * RAD_S_PER_RPM
        print(f"  {side} pump: shut-off {imp.a * w * w:.0f} mmHg, "
              f"preload sensitivity {1 / (imp.b * w + 2 * imp.k * 5 * LPM + c.R_cannula) / LPM:.3f} L/min per mmHg")

    runs = {sc.name: {b: models[b].simulate(sc) for b in configs} for sc in SCENARIOS}
    header = f"{'scenario':42s} {'design':34s} {'LAP max':>7s} {'LAP min':>7s} {'RAP max':>7s} " \
             f"{'RAP min':>7s} {'CO min':>6s} {'CO end':>6s} {'suction s':>9s}"
    print("\n" + header + "\n" + "-" * len(header))
    for sc in SCENARIOS:
        for b in configs:
            mt = metrics(runs[sc.name][b], c)
            print(f"{sc.name:42s} {b.value:34s} {mt['LAP_max']:7.1f} {mt['LAP_min']:7.1f} {mt['RAP_max']:7.1f} "
                  f"{mt['RAP_min']:7.1f} {mt['CO_min']:6.2f} {mt['CO_end']:6.2f} {mt['suction_s']:9.1f}")
    plot_scenarios(runs, configs, c, out_dir / "scenarios.png")

    gains = np.linspace(0, 300, 61)
    rates = {b: [growth_rate(build(b, K_bal_rpm_per_mmhg=k)) for k in gains]
             for b in (Balance.SPEED, Balance.SPEED_AS_PRINTED)}
    printed = np.array(rates[Balance.SPEED_AS_PRINTED])
    k_crit = float(np.interp(0.0, printed, gains)) if printed.max() > 0 else math.nan
    print(f"\nSlowest balance mode with no control: {printed[0]:.3f} 1/s. Eq. 71 as printed slows it at every "
          f"gain and goes unstable above K_bal = {k_crit:.0f} rpm/mmHg; the LAP-feedback law only speeds it up "
          f"(worst {max(rates[Balance.SPEED]):.3f} 1/s over 0-{gains[-1]:.0f}).")
    k_demo = 200.0
    svr_bump = Scenario("SVR +20%", t_end=300.0, svr_scale=_step(T0, 1.0, 1.2))
    traces = {b: build(b, K_bal_rpm_per_mmhg=k_demo).simulate(svr_bump)
              for b in (Balance.SPEED, Balance.SPEED_AS_PRINTED)}
    plot_eq71(gains, rates, traces, k_demo, out_dir / "eq71_stability.png")

    sweeps = {
        "SVR (Wood units)": (np.linspace(9, 36, 19), c.R_sys_wu, lambda v: Scenario("svr", svr_scale=_const(v / c.R_sys_wu))),
        "PVR (Wood units)": (np.linspace(0.5, 8, 16), c.R_pul_wu, lambda v: Scenario("pvr", pvr_scale=_const(v / c.R_pul_wu))),
        "Blood volume change (mL)": (np.linspace(-600, 900, 16), 0.0, lambda v: Scenario("vol", dV_ml=v)),
    }
    results = {}
    print("\nSteady state across the balance window (LAP / RAP mmHg, CO L/min)")
    for xlabel, (xs, baseline, make) in sweeps.items():
        results[xlabel] = (xs, baseline, {b: [models[b].steady_state(make(v)) for v in xs] for b in configs})
        for b in configs:
            cells = "  ".join(f"{v:g}:{r['LAP']:.0f}/{r['RAP']:.0f}/{r['CO']:.1f}"
                              for v, r in zip(xs[::3], results[xlabel][2][b][::3]))
            print(f"  {xlabel:26s} {SHORT[b]:34s} {cells}")
    plot_sweeps(results, configs, c, out_dir / "balance_window.png")
    print(f"\nFigures written to {out_dir.resolve()}")

    import matplotlib.pyplot as plt
    if plt.get_backend().lower() != "agg":
        for num in plt.get_fignums():   # shrink tall figures so their windows fit a laptop screen
            fig = plt.figure(num)
            fig.set_dpi(min(fig.get_dpi(), 850 / fig.get_size_inches()[1]))
        print("Close the figure windows to end the script.")
        plt.show()


if __name__ == "__main__":
    main()
