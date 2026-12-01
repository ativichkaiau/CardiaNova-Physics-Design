#!/usr/bin/env python3
"""Underlying physics for the 20 CardiaNova ideas, with worked numbers.

Every worked number is computed here, from cardianova_0d.py and cardianova_lab.py where the model
covers it, so the website and the simulator agree. Each parameter carries a tag:

  model        a value the 0D model uses and does not mark as a placeholder
  placeholder  a value the 0D model marks PLACEHOLDER (replace with bench or CFD data)
  assumed      a value not in the model, chosen for the worked example (also shown as a placeholder)
  literature   a published constant, cited

Run:  python tools/physics.py          writes docs/content/site.json (ideas[].physics, new references)
      python tools/physics.py --check  prints the numbers without writing
"""
from __future__ import annotations

import json
import math
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))

import cardianova_0d as m  # noqa: E402
import cardianova_lab as lab  # noqa: E402

SITE = ROOT / "docs" / "content" / "site.json"

# ------------------------------------------------------------------ new references (appended after 69)
NEW_REFS = {
    "giersiepen": "Giersiepen M, Wurzinger LJ, Opitz R, Reul H. Estimation of shear stress-related blood damage in heart valve prostheses: in vitro comparison of 25 aortic valves. Int J Artif Organs. 1990;13(5):300–6. doi:10.1177/039139889001300507",
    "pennes": "Pennes HH. Analysis of tissue and arterial blood temperatures in the resting human forearm. J Appl Physiol. 1948;1(2):93–122. doi:10.1152/jappl.1948.1.2.93",
    "kendall": "Kendall K. Thin-film peeling: the elastic term. J Phys D Appl Phys. 1975;8(13):1449–52. doi:10.1088/0022-3727/8/13/005",
    "zargham": "Zargham M, Gulak PG. Maximum achievable efficiency in near-field coupled power-transfer systems. IEEE Trans Biomed Circuits Syst. 2012;6(3):228–45.",
    "spertus": "Spertus J, Peterson E, Conard MW, Heidenreich PA, Krumholz HM, Jones P, et al. Monitoring clinical changes in patients with heart failure: a comparison of methods. Am Heart J. 2005;150(4):707–15. doi:10.1016/j.ahj.2004.12.010",
    "schweitzer": "Schweitzer G, Maslen EH, editors. Magnetic bearings: theory, design, and application to rotating machinery. Berlin: Springer; 2009.",
    "roberts": "Roberts SW. Control chart tests based on geometric moving averages. Technometrics. 1959;1(3):239–50.",
    "steketee": "Steketee J. Spectral emissivity of skin and pericardium. Phys Med Biol. 1973;18(5):686–94.",
}


def fmt(x, nd=2):
    return f"{x:,.{nd}f}"


def P(sym, value, tag, ref=None):
    p = {"sym": sym, "value": value, "tag": tag}
    if ref:
        p["ref"] = ref
    return p


def build(R):
    """R maps the short names above (and existing ones) to reference numbers."""
    model = m.build(m.Balance.AXIAL)
    d, c = model.dev, model.circ
    _, obs = model.evaluate(0.0, model.y0, m.Scenario("baseline"))
    MAP, LAP, RAP, PAP = obs["MAP"], obs["LAP"], obs["RAP"], obs["PAP"]
    QL, QR, PWR = obs["Q_L"], obs["Q_R"], obs["power_W"]
    rpm0 = d.rpm0
    w0 = rpm0 * m.RAD_S_PER_RPM
    aL = d.left.a
    hyd_w = ((MAP - LAP) * QL * m.LPM + (PAP - RAP) * QR * m.LPM) * m.W_PER_MMHG_ML_S

    mu = 3.5e-3        # Pa s, whole blood at high shear (assumed)
    rho = m.RHO
    D = 0.014          # m, graft inner diameter (assumed)
    out = {}

    # 1 ------------------------------------------------------------------ CT virtual fit
    Q = QL * m.LPM * 1e-6
    Re = 4 * rho * Q / (math.pi * mu * D)
    dL = 0.042
    dp_extra = 128 * mu * dL * Q / (math.pi * D ** 4) / m.PA_PER_MMHG
    out[1] = dict(
        equations=[
            {"tex": r"d_{\min}=\min_{\mathbf{x}\in\partial\Omega_{\text{device}}}\phi_{\text{patient}}(\mathbf{x})\;\ge\;\delta",
             "plain": "The device fits if its closest point stays at least a margin δ away from every structure in the segmented CT (φ is the signed distance to the patient's anatomy)."},
            {"tex": r"Re=\frac{4\rho Q}{\pi\mu D},\qquad \Delta P=\frac{128\,\mu L Q}{\pi D^{4}}",
             "plain": "Flow in a graft stays laminar below Re ≈ 2,300, and in laminar flow the pressure lost grows only in proportion to graft length."},
        ],
        worked=(f"At the left outflow ($Q={fmt(QL)}$ L/min, $D=14$ mm) $Re\\approx{Re:,.0f}$, laminar but close to transition. "
                f"The extra {dL*100:.1f} cm of graft that the BiVACOR fitting study found between port and pulmonary artery [{R[2]}] costs only "
                f"$\\Delta P\\approx{dp_extra:.2f}$ mmHg. So graft length is hydraulically cheap: the fit verdict should be driven by clearance and port angle (kinking), not length."),
        params=[P("Q", f"{fmt(QL)} L/min", "model"), P("D", "14 mm", "assumed"), P("μ", "3.5 mPa·s", "assumed"),
                P("ρ", "1,060 kg/m³", "model")],
        refs=[R[2]],
    )

    # 2 ------------------------------------------------------------------ click-lock cuffs
    w_max = d.rpm_max * m.RAD_S_PER_RPM
    p_shut = aL * w_max ** 2
    F = p_shut * m.PA_PER_MMHG * math.pi * (D / 2) ** 2
    F_map = MAP * m.PA_PER_MMHG * math.pi * (D / 2) ** 2
    SF = 4
    out[2] = dict(
        equations=[
            {"tex": r"F_p=p\,\frac{\pi D^{2}}{4},\qquad p_{\max}=a_L\,\omega_{\max}^{2}",
             "plain": "Blood pressure pushes the connector apart with a force equal to pressure times bore area; the worst case is the pump's shut-off head at top speed (outlet blocked)."},
            {"tex": r"F_{\text{lock}}\;\ge\;SF\,(F_{p,\max}+F_{\text{tug}})",
             "plain": "The lock must hold a safety factor above the worst pressure force plus any surgical tug."},
        ],
        worked=(f"At MAP {fmt(MAP,0)} mmHg a 14 mm connector carries $F_p={fmt(F_map)}$ N. The worst case is the left impeller's shut-off head at "
                f"{d.rpm_max:,.0f} rpm: $p_{{\\max}}={fmt(aL,5)}\\times{fmt(w_max,0)}^2={fmt(p_shut,0)}$ mmHg, giving $F_{{p,\\max}}={fmt(F)}$ N. "
                f"With $SF={SF}$ and no tug the lock needs about {fmt(SF*F,0)} N, a target for the bench pull-off test."),
        params=[P("a_L", f"{aL:.5f} mmHg/(rad/s)²", "placeholder"), P("ω_max", f"{d.rpm_max:,.0f} rpm", "model"),
                P("D", "14 mm", "assumed"), P("SF", str(SF), "assumed")],
        refs=[],
    )

    # 3 ------------------------------------------------------------------ re-entry package
    k30 = 1 / (1 - math.cos(math.radians(30)))
    out[3] = dict(
        equations=[
            {"tex": r"\frac{F}{w}=\frac{G}{1-\cos\theta}",
             "plain": "The force to peel tissue off a graft, per unit width, equals the adhesion energy G divided by (1 − cos of the peel angle) (Kendall, inextensible limit)."},
        ],
        worked=(f"The wrap works by lowering $G$: halve the adhesion energy and the dissection force halves. The angle matters as much: "
                f"a 30° peel needs $1/(1-\\cos 30^\\circ)={k30:.1f}\\times$ the force of a 90° peel ($1/(1-0)=1$). "
                f"So the explant tools should lift tissue steeply off the wrap. $G$ for scar on ePTFE is not yet measured; that is the bench test."),
        params=[P("G", "not measured", "assumed"), P("θ", "30° vs 90°", "assumed")],
        refs=[R["kendall"], R[7]],
    )

    # 4 ------------------------------------------------------------------ driveline anchor
    ratio = (4.5 / 6.0) ** 4
    out[4] = dict(
        equations=[
            {"tex": r"F_{\text{exit}}=F_{\text{tug}}\,\frac{k_{\text{skin}}}{k_{\text{skin}}+k_{\text{anchor}}}",
             "plain": "The anchor and the skin share a tug like two springs side by side; the stiffer anchor takes most of the load off the exit site."},
            {"tex": r"EI=E\,\frac{\pi\left(d_o^{4}-d_i^{4}\right)}{64}",
             "plain": "Cable bending stiffness rises with the fourth power of its diameter, so a thinner cable moves the exit site far less."},
        ],
        worked=(f"With an anchor four times stiffer than the skin path, the exit site feels $1/5$ of each tug: 20 N becomes 4 N. "
                f"Cutting a solid driveline from 6.0 to 4.5 mm leaves $(4.5/6)^4={ratio:.2f}$ of its bending stiffness, about {100*(1-ratio):.0f}% less; "
                f"a meta-analysis tied stiffer drivelines to more infection [{R[49]}]."),
        params=[P("k_anchor/k_skin", "4", "assumed"), P("F_tug", "20 N", "assumed"), P("d_o", "6.0 → 4.5 mm", "assumed")],
        refs=[R[49], R[11]],
    )

    # 5 ------------------------------------------------------------------ exit-site imaging
    T = 307.15
    dW = 4 / T * 100
    out[5] = dict(
        equations=[
            {"tex": r"W=\varepsilon\sigma T^{4}\;\Rightarrow\;\frac{\Delta W}{W}=4\,\frac{\Delta T}{T}",
             "plain": "Infrared cameras read emitted power, which rises with the fourth power of skin temperature, so a small warm spot gives a small but measurable signal."},
            {"tex": r"\mathbf{M}=\arg\min_{\mathbf{M}}\sum_{j=1}^{24}\big\lVert \mathbf{M}\,\mathbf{c}^{\text{meas}}_j-\mathbf{c}^{\text{ref}}_j\big\rVert^{2}",
             "plain": "The colour card's 24 known patches fix a 3 × 3 colour-correction matrix, so redness is compared under the same lighting every week."},
        ],
        worked=(f"Skin ($\\varepsilon\\approx0.98$ [{R['steketee']}]) at 34 °C is 307 K. A 1 K rise raises emitted power by $4/307={dW:.1f}\\%$. "
                f"A phone thermal camera with 0.1 K noise (NETD) would see that rise at about 10 times its noise. "
                f"The colour fit has 72 equations (24 patches × RGB) for 9 unknowns, so it stays well determined even with a few patches in shadow."),
        params=[P("ε", "0.98", "literature", R["steketee"]), P("T", "34 °C", "assumed"), P("NETD", "0.1 K", "assumed"),
                P("ΔT alert", "1 K", "assumed")],
        refs=[R["steketee"], R[13]],
    )

    # 6 ------------------------------------------------------------------ hemocompatibility gate
    r2 = d.left.r2_mm / 1e3
    U = w0 * r2

    def tau(h):
        return mu * U / h

    def hi(t, tau_):
        return 3.62e-5 * t ** 0.785 * tau_ ** 2.416

    t_res = 0.6
    t1, t03 = tau(1.0e-3), tau(0.3e-3)
    h1, h03 = hi(t_res, t1), hi(t_res, t03)
    out[6] = dict(
        equations=[
            {"tex": r"\tau=\mu\,\frac{\omega r}{h}",
             "plain": "In the gap between spinning rotor and housing, shear stress is blood viscosity times wall speed divided by gap width (Couette flow)."},
            {"tex": r"HI(\%)=3.62\times10^{-5}\,t^{0.785}\,\tau^{2.416}",
             "plain": "Red-cell damage grows steeply with shear (power 2.4) and more slowly with exposure time (power 0.8) (Giersiepen; t in s, τ in Pa)."},
            {"tex": r"NIH=\frac{100\,\Delta\text{fHb}\,V\,(1-\text{Hct})}{Q\,\Delta t}",
             "plain": "The blood-loop test reports free haemoglobin per 100 L pumped; the gate is NIH < 0.01 g/100 L (ASTM F1841)."},
        ],
        worked=(f"At the rim ($r_2=20$ mm) and {rpm0:,.0f} rpm the wall moves at $U={U:.2f}$ m/s. A 1.0 mm gap gives $\\tau={t1:.1f}$ Pa and, "
                f"over the 600 ms gate, $HI={h1:.4f}\\%$ per pass. Narrow the gap to 0.3 mm and $\\tau={t03:.1f}$ Pa, $HI={h03:.3f}\\%$: "
                f"{h03/h1:.0f}× more damage. That ratio is why the gate sets gap ≥ 1.0 mm; read the absolute HI with caution, since the power law was fitted to short exposures. Couette shear is also a floor: CFD adds secondary-flow peaks."),
        params=[P("r_2", f"{d.left.r2_mm:.0f} mm", "placeholder"), P("ω", f"{rpm0:,.0f} rpm", "model"),
                P("μ", "3.5 mPa·s", "assumed"), P("h", "1.0 mm (gate)", "model"), P("t", "600 ms (gate)", "model")],
        refs=[R["giersiepen"], R[14], R[54]],
    )

    # 7 ------------------------------------------------------------------ washout pulse
    H0 = aL * w0 ** 2
    s = 0.15
    dH = H0 * ((1 + s) ** 2 - 1)
    dV = math.pi * r2 ** 2 * 0.4e-3 * 1e6
    n99 = math.log(100)
    out[7] = dict(
        equations=[
            {"tex": r"H_0=a\,\omega^{2}\;\Rightarrow\;\frac{\Delta H_0}{H_0}=(1+s)^{2}-1",
             "plain": "Pump head rises with speed squared, so a modest speed pulse gives a much larger pressure pulse."},
            {"tex": r"\Delta V=\pi r^{2}\,\Delta x,\qquad c(n)=e^{-n}",
             "plain": "Each axial stroke sweeps a volume of fluid out of the gap; in a perfectly mixed pocket the old blood left after n volume exchanges is e^−n."},
        ],
        worked=(f"At {rpm0:,.0f} rpm the left shut-off head is $H_0={fmt(H0,1)}$ mmHg. A 15% speed pulse adds $(1.15^2-1)={100*((1+s)**2-1):.1f}\\%$, "
                f"about {fmt(dH,1)} mmHg. A ±0.2 mm axial stroke over a 20 mm radius sweeps $\\Delta V={dV:.2f}$ mL per stroke. "
                f"A perfectly mixed pocket needs $\\ln 100={n99:.1f}$ volumes for 99% washout; HeartMate 3 needs only 2.1–2.5 [{R[15]}], "
                f"close to plug flow. The pulse is a way to keep CardiaNova's gaps nearer plug flow too."),
        params=[P("a_L", f"{aL:.5f} mmHg/(rad/s)²", "placeholder"), P("s", "15%", "assumed"), P("Δx", "±0.2 mm", "assumed"),
                P("r", "20 mm", "placeholder")],
        refs=[R[15], R[54]],
    )

    # 8 ------------------------------------------------------------------ bearing signature
    cr = lab.clot_run()
    f1 = rpm0 / 60
    k_r = 20e3          # N/m (20 N/mm), assumed radial stiffness
    F_unb = k_r * d.deposit_vib_um * 1e-6
    me = F_unb / w0 ** 2
    mass_mg = me / 0.015 * 1e6
    out[8] = dict(
        equations=[
            {"tex": r"F_u=m\,e\,\omega^{2},\qquad x=\frac{F_u}{k_r}\quad(\omega\ll\omega_{\text{crit}})",
             "plain": "A deposit of mass m sitting e off-centre pulls the rotor round once per turn; the bearing lets the rotor orbit by force over stiffness."},
            {"tex": r"P_{\text{motor}}=\frac{P_{\text{hyd}}}{\eta}+P_{\text{fixed}}\Big(\frac{\omega}{\omega_0}\Big)^{2}+P_{\text{dep}}",
             "plain": "Motor power is pumping power over efficiency, plus fixed losses, plus the deposit's extra drag."},
        ],
        worked=(f"The signature appears at the rotation frequency $f_1={f1:.1f}$ Hz. The model's full deposit adds a {d.deposit_vib_um:.0f} µm orbit; "
                f"with $k_r=20$ N/mm that is $F_u={F_unb:.2f}$ N, or about {mass_mg:.0f} mg sitting 15 mm off-axis. "
                f"In the clot lab the vibration alert fires at {cr['t_vib']-m.T0:.0f} s after the deposit starts and the power alert at {cr['t_power']-m.T0:.0f} s, "
                f"so vibration warns {cr['t_power']-cr['t_vib']:.0f} s earlier (time is compressed)."),
        params=[P("ω", f"{rpm0:,.0f} rpm", "model"), P("Δx_dep", f"{d.deposit_vib_um:.0f} µm", "placeholder"),
                P("k_r", "20 N/mm", "assumed"), P("η", f"{d.eta_total:.2f}", "placeholder"), P("P_fixed", f"{d.P_fixed_w:.0f} W", "placeholder")],
        refs=[R[16], R[29], R[17]],
    )

    # 9 ------------------------------------------------------------------ sensorless balance
    bleed = model.simulate(m.SCENARIOS[0])
    ob = lab.observer(bleed, d.dP_atrial0)
    dpsat = d.x_max_mm / d.G_x_mm_per_mmhg
    cut = d.kappa_per_mm * d.x_max_mm
    out[9] = dict(
        equations=[
            {"tex": r"F_{\text{mag}}=k_i\,i-k_x\,x,\qquad F_{\text{hyd}}\approx A_{\text{eff}}\,(\text{LAP}-\text{RAP}-\Delta P_0)",
             "plain": "The magnetic bearing force is linear in coil current and rotor position; at rest it equals the net hydraulic push, which tracks LAP − RAP."},
            {"tex": r"x=G_x\,(\text{LAP}-\text{RAP}-\Delta P_0),\qquad a_R'=a_R\,(1-\kappa x)",
             "plain": "The rotor shifts in proportion to the imbalance and the shift narrows the right impeller's aperture, cutting right output (report Eqs. 235–236)."},
            {"tex": r"\widehat{\Delta P}=\Delta P_0+\frac{k_i\,i-k_x\,x}{A_{\text{eff}}}",
             "plain": "Read the current and position, and you have an estimate of LAP − RAP with no pressure sensor."},
        ],
        worked=(f"With $G_x={d.G_x_mm_per_mmhg:.2f}$ mm/mmHg and travel ±{d.x_max_mm:.1f} mm the shift saturates at a {dpsat:.0f} mmHg imbalance. "
                f"There $\\kappa x={d.kappa_per_mm:.3f}\\times{d.x_max_mm:.1f}={cut:.3f}$: right head drops {100*cut:.1f}%, and at 0.8 L/min per mm the right flow shifts by up to ±0.4 L/min. "
                f"In the observer lab (500 mL bleed, 10% calibration error) the estimate tracks LAP − RAP with {ob['rms']:.2f} mmHg RMS error, {ob['max_abs']:.2f} mmHg at worst."),
        params=[P("G_x", f"{d.G_x_mm_per_mmhg:.2f} mm/mmHg", "placeholder"), P("x_max", f"±{d.x_max_mm:.1f} mm", "placeholder"),
                P("κ", f"{d.kappa_per_mm:.3f} /mm", "model"), P("ΔP_0", f"{d.dP_atrial0:.1f} mmHg", "model")],
        refs=[R["schweitzer"], R[16], R[21], R[57]],
    )

    # 10 ----------------------------------------------------------------- PI controller
    gr_pi = m.growth_rate(m.build(m.Balance.PI))
    gr_pr = m.growth_rate(m.build(m.Balance.SPEED_AS_PRINTED))
    out[10] = dict(
        equations=[
            {"tex": r"\omega_{\text{cmd}}=\omega_0+K_p e+K_i\!\int e\,dt-K_g\max(0,P_g-\text{LAP}),\quad e=\text{LAP}-\text{LAP}^{*}",
             "plain": "Speed is corrected in proportion to the LAP error, plus its running total, minus a sharp cut if LAP falls toward suction."},
            {"tex": r"\tau\,\dot{\omega}=\omega_{\text{cmd}}-\omega,\qquad \dot{I}=\begin{cases}0 & \text{saturated or LAP}<P_g\\ e & \text{otherwise}\end{cases}",
             "plain": "The motor follows commands with a 2 s lag, and the integrator freezes at the speed limits or during suction (anti-windup)."},
        ],
        worked=(f"A 5 mmHg LAP rise adds $K_p e={d.K_bal_rpm_per_mmhg*5:.0f}$ rpm at once and $K_i e={d.Ki_rpm_per_mmhg_s*5:.0f}$ rpm every second after; "
                f"the integral time is $K_p/K_i={d.K_bal_rpm_per_mmhg/d.Ki_rpm_per_mmhg_s:.0f}$ s. If LAP falls to 1 mmHg the guard cuts "
                f"${d.K_guard_rpm_per_mmhg:.0f}\\times({d.P_guard:.0f}-1)={d.K_guard_rpm_per_mmhg*(d.P_guard-1):.0f}$ rpm. "
                f"Linearised at the design point, the slowest eigenvalue is {gr_pi:.3f} s⁻¹ (time constant {-1/gr_pi:.1f} s): stable, and the integral removes steady-state LAP error."),
        params=[P("K_p", f"{d.K_bal_rpm_per_mmhg:.0f} rpm/mmHg", "model"), P("K_i", f"{d.Ki_rpm_per_mmhg_s:.0f} rpm/(mmHg·s)", "placeholder"),
                P("K_g", f"{d.K_guard_rpm_per_mmhg:.0f} rpm/mmHg", "model"), P("P_g", f"{d.P_guard:.0f} mmHg", "model"),
                P("τ", f"{d.tau_speed_s:.0f} s", "model")],
        refs=[R[23], R[25], R[22]],
    )

    # 11 ----------------------------------------------------------------- fail-operational
    w_star = math.sqrt((MAP - LAP) / aL)
    rpm_star = w_star / m.RAD_S_PER_RPM
    t_star = d.tau_speed_s * math.log(w0 / w_star)
    E = PWR * 30
    C = 2 * E / (12 ** 2 - 6 ** 2)
    out[11] = dict(
        equations=[
            {"tex": r"\omega(t)=\omega_0\,e^{-t/\tau},\qquad \omega^{*}=\sqrt{\frac{\text{MAP}-\text{LAP}}{a_L}}",
             "plain": "Without power the rotor coasts down; below ω* the left impeller can no longer hold the aortic pressure and blood flows backwards."},
            {"tex": r"t^{*}=\tau\ln\frac{\omega_0}{\omega^{*}},\qquad E=P\,t_{\text{ride}},\qquad C=\frac{2E}{V_1^{2}-V_2^{2}}",
             "plain": "Time to backflow, the energy needed to ride through an outage, and the capacitor that stores it."},
        ],
        worked=(f"With MAP − LAP = {MAP-LAP:.1f} mmHg, $\\omega^*={w_star:.1f}$ rad/s = {rpm_star:,.0f} rpm, only {100*(1-rpm_star/rpm0):.0f}% below the operating speed. "
                f"Coasting with $\\tau={d.tau_speed_s:.0f}$ s reaches it in $t^*={t_star:.2f}$ s, so backflow starts within half a second of an outage. "
                f"Riding through 30 s at {PWR:.2f} W needs $E={E:.0f}$ J: a {C:.1f} F supercapacitor discharged from 12 to 6 V, or the implanted battery."),
        params=[P("a_L", f"{aL:.5f} mmHg/(rad/s)²", "placeholder"), P("τ", f"{d.tau_speed_s:.0f} s", "model"),
                P("P", f"{PWR:.2f} W", "placeholder"), P("V_1→V_2", "12 → 6 V", "assumed")],
        refs=[R[60], R[5]],
    )

    # 12 ----------------------------------------------------------------- hybrid TET
    def eta_link(k, q):
        chi = k * k * q * q
        return chi / (1 + math.sqrt(1 + chi)) ** 2

    e2, e1 = eta_link(0.2, 100), eta_link(0.1, 100)
    out[12] = dict(
        equations=[
            {"tex": r"\eta_{\max}=\frac{\chi}{\left(1+\sqrt{1+\chi}\right)^{2}},\qquad \chi=k^{2}Q_1Q_2",
             "plain": "The best a resonant link can do depends only on coil coupling k and the coils' quality factors Q."},
            {"tex": r"P_{\text{loss}}=P\Big(\frac{1}{\eta}-1\Big),\qquad t_{\text{batt}}=\frac{E_{\text{batt}}}{P}",
             "plain": "Whatever the link wastes becomes heat under the skin; the implanted battery sets the untethered time."},
        ],
        worked=(f"With $Q_1=Q_2=100$: at $k=0.2$, $\\chi=400$ and $\\eta={100*e2:.1f}\\%$; if the coils drift apart to $k=0.1$, $\\eta={100*e1:.1f}\\%$. "
                f"At the model's {PWR:.2f} W that is {PWR*(1/e2-1):.2f} W versus {PWR*(1/e1-1):.2f} W of coil heat, which is why idea 13 matters. "
                f"A 20 Wh implanted pack gives {20/PWR:.1f} h untethered."),
        params=[P("k", "0.1–0.2", "assumed"), P("Q_1, Q_2", "100", "assumed"), P("P", f"{PWR:.2f} W", "placeholder"),
                P("E_batt", "20 Wh", "assumed")],
        refs=[R["zargham"], R[26], R[27]],
    )

    # 13 ----------------------------------------------------------------- thermal
    loss = PWR * (1 / e2 - 1)
    area = 50e-4
    q = loss / area
    kt, wb, rc = 0.5, 5e-4, 3.8e6
    heff = math.sqrt(kt * wb * rc)
    dT = q / heff
    pmax = 1.5 * heff * area
    out[13] = dict(
        equations=[
            {"tex": r"\rho c\,\frac{\partial T}{\partial t}=k\nabla^{2}T+\omega_b\rho_b c_b\,(T_a-T)+q_m",
             "plain": "Tissue heats by conduction and is cooled by blood perfusion (Pennes bioheat equation)."},
            {"tex": r"\Delta T\approx\frac{q''}{\sqrt{k\,\omega_b\rho_b c_b}}",
             "plain": "For a flat heat source on perfused tissue, the steady rise is heat flux over an effective perfusion conductance (1-D, an upper bound)."},
        ],
        worked=(f"Coil loss from idea 12 ({loss:.2f} W) over a 50 cm² coil is $q''={q:.0f}$ W/m². With $k=0.5$ W/m·K and perfusion "
                f"$\\omega_b\\rho_b c_b={wb*rc:.0f}$ W/m³·K, $\\sqrt{{k\\,\\omega_b\\rho_b c_b}}={heff:.1f}$ W/m²·K and $\\Delta T\\approx{dT:.1f}$ K. "
                f"That 1-D bound is above the 2 °C limit, the same size as the 3 °C measured in pigs [{R[27]}]. To stay under the +1.5 °C throttle, "
                f"coil loss must stay below about {pmax:.2f} W, so charging must slow down."),
        params=[P("k", "0.5 W/m·K", "assumed"), P("ω_b", "0.0005 s⁻¹", "assumed"), P("ρ_b c_b", "3.8 MJ/m³·K", "assumed"),
                P("A_coil", "50 cm²", "assumed"), P("P_loss", f"{loss:.2f} W", "assumed")],
        refs=[R["pennes"], R[27], R[28]],
    )

    # 14 ----------------------------------------------------------------- telemetry
    lam, Lk, sig = 0.1, 3.0, 0.15
    sz = sig * math.sqrt(lam / (2 - lam))
    thr = Lk * sz
    fixed = 0.08 * PWR
    out[14] = dict(
        equations=[
            {"tex": r"z_t=\lambda x_t+(1-\lambda)\,z_{t-1},\qquad \sigma_z=\sigma\sqrt{\frac{\lambda}{2-\lambda}}",
             "plain": "An exponentially weighted average smooths daily power readings and shrinks their noise."},
            {"tex": r"\text{alert if }\;|z_t-\hat{\mu}|>L\,\sigma_z",
             "plain": "Alert when the smoothed signal leaves the band learnt from this patient's own 14-day baseline."},
        ],
        worked=(f"Baseline motor power is {PWR:.2f} W. With day-to-day noise $\\sigma=0.15$ W, $\\lambda=0.1$ and $L=3$: $\\sigma_z={sz:.3f}$ W and the alert band is ±{thr:.2f} W "
                f"({100*thr/PWR:.1f}% of baseline). A fixed 8% threshold would wait for {fixed:.2f} W, about {fixed/thr:.0f}× more drift."),
        params=[P("P_0", f"{PWR:.2f} W", "placeholder"), P("σ", "0.15 W", "assumed"), P("λ", "0.1", "assumed"), P("L", "3", "assumed")],
        refs=[R["roberts"], R[29], R[17]],
    )

    # 15 ----------------------------------------------------------------- PA sensor
    lap_hat = PAP - QR * c.R_pul_wu
    gamma = 0.2
    n_e = -1 / math.log(1 - gamma)
    out[15] = dict(
        equations=[
            {"tex": r"\widehat{\text{LAP}}=\overline{\text{PAP}}-Q_R\cdot\text{PVR}",
             "plain": "With continuous flow, mean PA pressure minus the pressure lost across the lungs gives left atrial pressure."},
            {"tex": r"b_{k+1}=b_k+\gamma\,(y_k-\hat{y}_k),\qquad \delta\text{LAP}=\delta\text{PAP}+Q_R\,\delta\text{PVR}",
             "plain": "Each daily reading nudges the estimator's bias; the error budget shows PVR uncertainty matters most."},
        ],
        worked=(f"At baseline $\\widehat{{\\text{{LAP}}}}={PAP:.0f}-{QR:.1f}\\times{c.R_pul_wu:.1f}={lap_hat:.1f}$ mmHg (L/min × Wood units = mmHg), matching the model's LAP. "
                f"An error of 0.5 WU in PVR shifts the estimate by {QR*0.5:.1f} mmHg, so the twin must refit PVR. With $\\gamma=0.2$ the bias settles with a time constant of "
                f"{n_e:.1f} daily readings, slow enough that one bad reading moves it only 20%."),
        params=[P("PAP", f"{PAP:.0f} mmHg", "model"), P("Q_R", f"{QR:.1f} L/min", "model"), P("PVR", f"{c.R_pul_wu:.1f} WU", "model"),
                P("γ", "0.2", "assumed")],
        refs=[R[62], R[31], R[32]],
    )

    # 16 ----------------------------------------------------------------- digital twin
    tw = lab.fit_twin()
    tb = lab.fit_twin(map_bias=5.0)
    out[16] = dict(
        equations=[
            {"tex": r"\hat{\boldsymbol\theta}=\arg\min_{\boldsymbol\theta}\sum_{i}\Big(\frac{y_i-h_i(\boldsymbol\theta)}{\sigma_i}\Big)^{2},\quad \boldsymbol\theta=(\ln\text{SVR},\ln\text{PVR},\Delta V)",
             "plain": "The twin picks the patient parameters that best explain what the implant measures, weighting each signal by its noise."},
            {"tex": r"\big(J^{\mathsf T}J+\lambda\,\mathrm{diag}\,J^{\mathsf T}J\big)\,\Delta\boldsymbol\theta=-J^{\mathsf T}\mathbf r,\qquad \mathrm{Cov}(\hat{\boldsymbol\theta})\approx\big(J^{\mathsf T}J\big)^{-1}",
             "plain": "Levenberg–Marquardt steps toward the best fit; the same Jacobian says how certain each parameter is."},
        ],
        worked=(f"From MAP, both pump flows and the rotor's axial position, the twin lab recovers a hidden patient exactly (SVR ×{tw['fit']['svr']:.2f}, PVR ×{tw['fit']['pvr']:.2f}, "
                f"ΔV {tw['fit']['dV']:.0f} mL). With a +5 mmHg cuff error, SVR and PVR are still right, but ΔV comes out {tb['fit']['dV']:.0f} mL "
                f"({tb['fit']['dV']-tw['fit']['dV']:+.0f} mL): a MAP bias aliases into blood volume. That is the identifiability gap to test first."),
        params=[P("σ_MAP", "2 mmHg", "model"), P("σ_Q", "0.05 L/min", "model"), P("σ_x", "0.01 mm", "model")],
        refs=[R[63], R[33]],
    )

    # 17 ----------------------------------------------------------------- procedure pack
    p = 0.01
    pe = 1 - (1 - p) ** 4
    pe2 = 1 - (1 - p / 2) ** 4
    out[17] = dict(
        equations=[
            {"tex": r"P(\text{no error})=\prod_{i=1}^{n}(1-p_i)",
             "plain": "A quantitative model rather than physics: every connection is a chance to make an error, and the chances multiply."},
        ],
        worked=(f"Four connections at $p=1\\%$ each give a {100*pe:.1f}% chance of at least one error per implant. Colour-and-symbol coding that halves $p$ "
                f"brings it to {100*pe2:.1f}%. The mock-implant study should measure $p$ with and without the kit."),
        params=[P("n", "4 connections", "model"), P("p", "1% per connection", "assumed")],
        refs=[R[64], R[65]],
    )

    # 18 ----------------------------------------------------------------- emergency kit
    wh = 2 * 14.4 * 3.4
    out[18] = dict(
        equations=[
            {"tex": r"t_{\text{swap}}<t_{\text{ride}}=\frac{E_{\text{store}}}{P},\qquad t^{*}=\tau\ln\frac{\omega_0}{\omega^{*}}",
             "plain": "A controller swap is safe only if it finishes before the stored energy runs out; without ride-through, backflow starts at t*."},
            {"tex": r"t_{\text{backup}}=\frac{E_{\text{batt}}}{P}",
             "plain": "The grab bag's batteries set how long the patient can wait for help."},
        ],
        worked=(f"Without ride-through, backflow begins {t_star:.2f} s after the cable comes out (idea 11). With {E:.0f} J stored, the swap has 30 s. "
                f"Two 14.4 V, 3.4 Ah backup batteries hold {wh:.0f} Wh: about {wh/PWR:.0f} h at {PWR:.2f} W."),
        params=[P("P", f"{PWR:.2f} W", "placeholder"), P("τ", f"{d.tau_speed_s:.0f} s", "model"), P("E_batt", f"{wh:.0f} Wh", "assumed")],
        refs=[R[36], R[66]],
    )

    # 19 ----------------------------------------------------------------- comfort mode
    q2200 = d.left.flow(MAP - LAP, 2200, c.R_cannula) / m.LPM
    q2100 = d.left.flow(MAP - LAP, 2100, c.R_cannula) / m.LPM
    out[19] = dict(
        equations=[
            {"tex": r"\Delta P=a\,\omega^{2}-b\,\omega Q-k\,Q|Q|",
             "plain": "The pump curve (report Eqs. 57–59): head falls as flow rises, and a slower rotor makes less head."},
            {"tex": r"Q(\omega)=0\;\text{ at }\;\omega^{*}=\sqrt{\frac{\text{MAP}-\text{LAP}}{a}}",
             "plain": "Below ω* the left pump stops holding pressure, so a step-down past it is a step into regurgitation, not just less flow."},
        ],
        worked=(f"Holding today's pressures, left flow falls from {QL:.1f} L/min at {rpm0:,.0f} rpm to {q2200:.1f} at 2,200 and {q2100:.1f} at 2,100, "
                f"and reaches zero at {rpm_star:,.0f} rpm. A comfort-mode ramp therefore covers a narrow speed band; the protocol should state that the "
                f"final step causes backflow, so the clinicians and family know what to expect."),
        params=[P("a, b, k", "left impeller map", "placeholder"), P("MAP − LAP", f"{MAP-LAP:.0f} mmHg", "model")],
        refs=[R[37], R[38]],
    )

    # 20 ----------------------------------------------------------------- PROs
    z = 1.959964 + 0.841621
    n = math.ceil(2 * z ** 2 * 16 ** 2 / 5 ** 2)
    out[20] = dict(
        equations=[
            {"tex": r"n=\frac{2\,(z_{1-\alpha/2}+z_{1-\beta})^{2}\,\sigma^{2}}{\delta^{2}}",
             "plain": "A statistical model rather than physics: patients needed per group to detect a change δ in KCCQ against its spread σ."},
        ],
        worked=(f"The smallest important KCCQ change is about 5 points, with a spread near 16 points [{R['spertus']}]. With α = 0.05 and 80% power, "
                f"$n=2\\times{z:.2f}^2\\times16^2/5^2\\approx{n}$ patients per group, so a single-centre TAH study needs within-patient trends, not group comparisons."),
        params=[P("δ", "5 points", "literature", R["spertus"]), P("σ", "16 points", "literature", R["spertus"]), P("α, power", "0.05, 80%", "assumed")],
        refs=[R["spertus"], R[39]],
    )
    return out


def main():
    check = "--check" in sys.argv
    site = json.loads(SITE.read_text())
    refs = site["references"]
    R = {i: i for i in range(1, len(refs) + 1)}
    for key, text in NEW_REFS.items():
        if text in refs:
            R[key] = refs.index(text) + 1
        else:
            refs.append(text)
            R[key] = len(refs)
    phys = build(R)
    for idea in site["ideas"]:
        p = phys[idea["n"]]
        idea["physics"] = p
        idea["refs"] = sorted(set(idea["refs"]) | set(p["refs"]))
    site["physicsTags"] = {
        "model": "From the CardiaNova 0D model",
        "placeholder": "Placeholder in the 0D model, to be replaced with bench or CFD data",
        "assumed": "Assumed for this worked example (placeholder)",
        "literature": "Published value",
    }
    if check:
        for n in sorted(phys):
            print(n, phys[n]["worked"], "\n")
        return
    SITE.write_text(json.dumps(site, ensure_ascii=False, indent=2) + "\n")
    print(f"wrote physics for {len(phys)} ideas; references now {len(refs)}")


if __name__ == "__main__":
    main()
