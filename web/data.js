export const makers = {
  orig: 'Origin',
  aegs: 'Aegis',
  anvl: 'Anvil',
  rsi: 'RSI',
  drak: 'Drake',
  misc: 'MISC',
  crus: 'Crusader',
  argo: 'Argo',
  banu: 'Banu',
  cnou: 'Consolidated Outland',
  grin: 'Greycat',
  espr: 'Esperia',
  gama: 'Gatac',
  glsn: 'Grey’s Market',
  krig: 'Kruger',
  mrai: 'Mirai',
  tmbl: 'Tumbril',
  vncl: 'Vanduul',
  xian: 'Aopoa',
  xnaa: 'Aopoa',
};
export const themes = Object.keys(makers).filter((id) => id !== 'xnaa');
export function manufacturerKey(manufacturer) {
  const brand = slug(manufacturer).replace(/^(vehiclemanufacturer|manufacturer|vehiclemaker|manuf)/, '');
  if (brand.startsWith('greys')) return 'glsn';
  if (brand.startsWith('musashiindustrial')) return 'misc';
  if (brand.startsWith('robertsspaceindustries')) return 'rsi';
  if (brand.startsWith('aopoa') || brand === 'xnaa') return 'xian';
  return themes.find((k) => brand.startsWith(slug(makers[k])) || brand === k);
}
export function themeFor(className, manufacturer, displayName) {
  const code = String(className || '')
    .trim()
    .toLowerCase();
  const parts = code.split(/[^a-z0-9]+/);
  const prefix = parts.find((id) => Object.hasOwn(makers, id));
  if (prefix) return prefix === 'xnaa' ? 'xian' : prefix;
  return manufacturerKey(manufacturer) || manufacturerKey(displayName) || manufacturerKey(code) || 'mono';
}
export const slug = (s) =>
  String(s || '')
    .normalize('NFKD')
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '');
export const words = (s) => String(s || '').replaceAll('_', ' ');
export const title = (id) =>
  words(id?.slice(id.indexOf('_') + 1))
    .toUpperCase()
    .replace(/(\d)I\b/g, '$1i');
export const maker = (id) => makers[id?.split('_')[0]] || id?.split('_')[0] || '';
export function identify(v, models) {
  if (!v) return '';
  const code = String(v.class_name || '')
    .trim()
    .toLowerCase();
  if (models.includes(code)) return code;
  const key = Object.keys(makers).find((k) => code.startsWith(k + '_')) || manufacturerKey(v.manufacturer);
  const options = models.filter(
    (id) => !key || id.startsWith(key + '_') || (['xian', 'xnaa'].includes(key) && /^(xian|xnaa)_/.test(id)),
  );
  const clean = (x) =>
    slug(x).replace(
      /^(originjumpworks|aegisdynamics|anvilaerospace|robertsspaceindustries|drakeinterplanetary)/,
      '',
    );
  const names = [code, v.name].filter(Boolean).map(clean);
  const exact = options.find((id) =>
    names.some((n) => [slug(id), slug(maker(id) + title(id)), slug(title(id))].includes(n)),
  );
  if (exact) return exact;
  // The local Fleet Week file has an extra suffix. A P or M is a
  // separate hull, so never fall back to the other variant.
  if (!key || key === 'aegs') {
    for (const name of [code, v.name]) {
      const variant = String(name || '')
        .toLowerCase()
        .match(/(?:^|[^a-z0-9]|aegs|aegis)idris[\s_-]*([mp])(?=$|[^a-z0-9])/);
      if (!variant) continue;
      const base = 'aegs_idris_' + variant[1];
      return [base, base + '_fw_25'].find((id) => options.includes(id)) || '';
    }
  }
  // Prefer the longest whole model stem in variant names, never a partial
  // match like 100i -> 100 or 600i -> 600 when the only model is unrelated.
  const aliases = {
    orig_600i: ['600iexplorer', '600itouring'],
    orig_890jump: ['890j'],
    aegs_vanguard: ['vanguardwarden'],
    anvl_lightning_f8: ['f8clightning', 'f8alightning'],
    anvl_c8_pisces: ['piscesc8'],
    crus_star_runner: ['mercurystarrunner'],
  };
  const tokens = words(code + ' ' + (v.name || ''))
    .toLowerCase()
    .split(/[^a-z0-9]+/);
  return (
    options
      .sort((a, b) => b.length - a.length)
      .find(
        (id) =>
          aliases[id]?.some((alias) => names.some((n) => n.endsWith(alias))) ||
          (key &&
            title(id)
              .toLowerCase()
              .split(' ')
              .every((t) => tokens.includes(t))),
      ) || ''
  );
}

export function sample() {
  const active = (active) => ({ enabled: true, active });
  const gauge = (current, max = 100) => ({ current, max });
  return {
    vehicle: {
      state: {
        name: 'Origin 600i',
        class_name: 'ORIG_600i',
        manufacturer: 'Origin Jumpworks',
        type: 'SPACESHIP',
        health: 0.98,
        shields: { level: 0.92, faces: [1, 0.83, 0.94, 0.91] },
        master_mode: { mode: 'SCM', spooled: true },
        lights_enabled: false,
        doors: { open_state: 'CLOSED', lock_state: 'LOCKED' },
        annunciators: {
          pwr: 'NOMINAL',
          wpn: 'NOMINAL',
          thr: 'NOMINAL',
          shld: 'NOMINAL',
          cool: 'NOMINAL',
          radr: 'NOMINAL',
          qdrv: 'OFF',
          prox: 'OFF',
          hit: 'OFF',
          misl: 'OFF',
        },
        power: {
          powerplants: true,
          engines: true,
          weapons: true,
          coolers: true,
          life_support: true,
          gravity_generators: true,
          sensors: true,
          shield_generators: true,
          shield_emitters: true,
        },
        flight: {
          state: { gear: 'RETRACTED', vtol: 'RETRACTED', is_landed: false },
          settings: {
            ifcs_coupled: active(true),
            ifcs_esp: active(true),
            ifcs_gravity_compensation: active(true),
            ifcs_g_safe: active(true),
            ifcs_cruise_mode: active(false),
            ifcs_speed_limiter: active(true),
            ifcs_proximity_assist: active(false),
            ifcs_stability: active(true),
            ifcs_wind_compensation: active(true),
            ifcs_core: active(true),
            advanced_hud_enabled_scm: true,
            advanced_hud_enabled_nav: true,
            advanced_hud_labels: false,
            course_prediction: true,
            flight_light_amplification: false,
          },
          instruments: {
            speed: 148,
            heading: 309,
            hydrogen_fuel: 0.86,
            quantum_fuel: 0.72,
            g_meter: gauge(1.2, 4.8),
            boost: { reserves: 0.88, engaged: false, critical: false },
            altitude: 6250,
            radar_altitude: 5822,
            vertical_speed_indicator: 14,
            atmospheric_density: 0.02,
          },
        },
        quantum_travel: {
          state: 'IDLE',
          spool_ratio: 0,
          calibration_ratio: 0,
          destination: { display_name: 'Port Tressler' },
          remaining_distance_m: 12400283,
        },
      },
    },
    weapons: {
      settings: {
        precision_lines: true,
        use_lag_pips: false,
        use_fading_pips: true,
        use_single_pips: false,
        gimbals_locked: true,
        staggered_fire: false,
        magnified_ui: false,
      },
      preset_name: 'Guns (All)',
      preset_index: 0,
      weapons: ['M7A', 'M7A', 'M7A', 'CF-337 Panther', 'CF-337 Panther'].map((name, i) => ({
        name,
        is_powered: true,
        ready_to_fire: true,
        contained_in_preset: true,
        ammo: i < 3 ? 38 : 72,
        groups: [true, i < 3, i >= 3, false],
      })),
      countermeasures: [
        { type: 'DECOY', amount: 48 },
        { type: 'NOISE', amount: 5 },
      ],
    },
    actor: {
      state: {
        player_name: 'Pilot',
        locomotion: 'SEATED',
        crew_role: 'PILOT',
        operator_mode: 'COMBAT',
        crime_stat: 0,
        uec_balance: 138500,
        location: {
          hierarchy: [{ display_name: 'Stanton' }, { display_name: 'microTech' }],
          jurisdiction: { display_name: 'microTech' },
          armistice_zone: false,
        },
        tracked_contract: {
          details: {
            title: 'Patrol the outskirts',
            giver_name: 'microTech',
            current_objective: { text: 'Travel to Port Tressler' },
            objectives_completed: 1,
            objectives_total: 3,
          },
        },
      },
      vitals: {
        health: gauge(100),
        oxygen: gauge(98),
        body_temperature: gauge(36.8, 42),
        hunger: gauge(76),
        thirst: gauge(64),
        heart_rate: 72,
        pressure: 1,
        gravity: 1,
      },
      environment: { external_temperature: 21, breathable_atmosphere: true, ambient_radiation_rate: 0 },
    },
    game: {
      state: 'IN_GAME',
      game_mode: 'Persistent Universe',
      debug: {
        fps: 94,
        frame_time_ms: 10.64,
        gpu_ms: 8.02,
        network: { ping_ms: 26, packet_loss_percent: 0 },
        server: { fps: 30 },
        vram: { used_mb: 8392, budget_mb: 16384 },
      },
    },
    pips: [3, 4, 4, 2, 1, 1, 1],
    capacity: 20,
    signatures: ['12.6K', '18.4K', '9.7K'],
  };
}

export const actions = {
  ports: 'v_toggle_all_portlocks',
  star_map: 'v_starmap',
  open_doors: 'v_open_all_doors',
  close_doors: 'v_close_all_doors',
  lock_doors: 'v_lock_all_doors',
  unlock_doors: 'v_unlock_all_doors',
  open_ports: 'v_unlock_all_ports',
  close_ports: 'v_lock_all_ports',
  power: 'v_power_toggle',
  weapons: 'v_power_toggle_weapons',
  engines: 'v_power_toggle_thrusters',
  shields: 'v_power_toggle_shields',
  gear: 'v_toggle_landing_system',
  vtol: 'v_vtol_toggle',
  lights: 'v_lights',
  doors: 'v_toggle_all_doors',
  lock: 'v_toggle_all_doorlocks',
  gimbal: 'v_weapon_gimbals_state_toggle',
  staggered_fire: 'v_weapon_staggered_fire_toggle',
  precision_lines: 'v_weapon_pip_prec_line_toggle',
  use_single_pips: 'v_weapon_pip_combination_type_toggle',
  use_lag_pips: 'v_weapon_pip_toggle_lead_lag',
  use_fading_pips: 'v_weapon_pip_fade_toggle',
  magnified_ui: 'v_weapon_ui_scale_toggle',
  coupled: 'v_ifcs_vector_decoupling_toggle',
  esp: 'v_ifcs_toggle_esp',
  gravity_compensation: 'v_ifcs_gravity_compensation_toggle',
  g_safe: 'v_ifcs_toggle_gforce_safety',
  cruise: 'v_ifcs_throttle_swap_mode',
  speed_limiter: 'v_ifcs_speed_limiter_toggle',
  proximity_assist: 'v_ifcs_proximity_assist_toggle',
  stability: 'v_ifcs_stability_toggle',
  core: 'v_ifcs_core_toggle',
  wind_compensation: 'v_ifcs_wind_compensation_toggle',
  command_behaviour: 'v_ifcs_command_toggle',
  flight_light_amplification: 'v_light_amplification_toggle',
  ping: 'v_invoke_ping',
  landing_request: 'v_atc_request',
  hail: 'v_target_hail',
  flight_ready: 'v_flightready',
  quantum: 'v_toggle_qdrive_engagement',
  scan: 'v_set_scan_mode',
  operator_mode: 'v_operator_mode_cycle_forward',
  master_mode: 'v_master_mode_cycle',
};
