// Odyssey approach profiles, not SDK classifications or braking performance.
// Size sources, exceptions and the threshold policy are in docs/ship-classes.md.
import { identify, slug } from './data.js';

export const thresholds = Object.freeze({
  small: Object.freeze({ caution: 6, urgent: 3 }),
  medium: Object.freeze({ caution: 9, urgent: 4 }),
  large: Object.freeze({ caution: 14, urgent: 6 }),
  xl: Object.freeze({ caution: 20, urgent: 9 }),
});

// Class-name stems from the local GLB collection. The automatic profile is
// selected from the actual vehicle even with a manually overridden hologram.
const groups = {
  small: `
    aegs_avenger_stalker aegs_eclipse aegs_gladius aegs_sabre aegs_sabre_firebird
    aegs_sabre_peregrine aegs_sabre_raven aegs_sabre_raven_ex
    anvl_arrow anvl_auxilia anvl_ballista anvl_c8_pisces anvl_c8r_pisces anvl_c8x_pisces_expedition
    anvl_centurion anvl_gladiator anvl_hawk anvl_hornet_f7a_mk1 anvl_hornet_f7a_mk2
    anvl_hornet_f7c anvl_hornet_f7cm_mk2 anvl_hurricane anvl_lightning_f8 anvl_spartan anvl_terrapin
    argo_mpuv argo_mpuv_1t banu_defender cnou_hoverquad cnou_mustang_beta cnou_nomad
    crus_intrepid drak_buccaneer drak_clipper drak_command_module drak_cutter
    drak_dragonfly drak_dragonfly_pink drak_dragonfly_yellow drak_golem drak_golem_ox
    drak_herald drak_marauder drak_pitbull drak_vulture espr_talon glsn_basher
    krig_l21_wolf krig_l22_alphawolf krig_p52_merlin krig_p72_archimedes krig_s65_stingray
    misc_fortune misc_fury misc_fury_lx misc_fury_miru misc_hull_a misc_prospector misc_razor
    misc_starlite mrai_guardian mrai_guardian_mx mrai_pulse mrai_pulse_lx
    orig_100i orig_125a orig_135c orig_300i orig_315p orig_325a orig_350r orig_85x
    orig_m50 orig_m60 orig_m80 orig_x1 orig_x1_force orig_x1_velocity
    rsi_aurora_gs_cl rsi_aurora_mk2 rsi_lynx rsi_mantis rsi_meteor rsi_salvation
    rsi_scorpius rsi_skylark rsi_ursa_medivac_stealth rsi_ursa_rover rsi_ursa_rover_emerald
    rsi_ursa_rover_survey tmbl_nova tmbl_storm vncl_blade xian_nox xian_nox_kue xnaa_santokyai`,
  medium: `
    aegs_vanguard anvl_paladin argo_atls argo_atls_geo argo_atls_ikti argo_csv_cargo argo_mole
    argo_moth argo_raft argo_srv crus_spirit_a1 crus_starfighter_ion drak_cutlass_black
    drak_cutlass_blue drak_cutlass_red drak_mule espr_prowler espr_prowler_utility gama_syulen
    glsn_shiv grin_mdc grin_mfc grin_mtc grin_ptv grin_ptv_nocrimesagainst grin_roc grin_roc_ds
    grin_stv grin_utv misc_freelancer misc_raptor misc_raptor_cargo misc_reliant misc_starlancer_max
    rsi_zeus_cl tmbl_cyclone tmbl_cyclone_mt vncl_glaive vncl_scythe vncl_stinger xian_scout`,
  large: `
    aegs_hammerhead aegs_hammerhead_gs aegs_redeemer aegs_retaliator aegs_tiburon
    anvl_asgard anvl_carrack anvl_valkyrie crus_star_runner crus_starlifter_a2
    drak_caterpillar drak_corsair drak_ironclad gama_hyun gama_railen gama_tyilui
    misc_hull_b misc_hull_c misc_starfarer misc_starlancer_tac orig_400i orig_600i
    rsi_apollo_triage rsi_constellation_andromeda rsi_constellation_aquila_gs
    rsi_constellation_mk5_centaurus rsi_constellation_phoenix_gs rsi_constellation_taurus
    rsi_constellation_taurus_gs rsi_galaxy rsi_hermes rsi_perseus`,
  xl: `
    aegs_idris_m aegs_idris_p_fw_25 aegs_javelin aegs_reclaimer anvl_liberator orig_890jump
    rsi_polaris vncl_mauler`,
};

export const shipClasses = Object.freeze(
  Object.fromEntries(
    Object.entries(groups).flatMap(([size, ids]) =>
      ids
        .trim()
        .split(/\s+/)
        .map((id) => [id, size]),
    ),
  ),
);
const models = Object.keys(shipClasses);
const lookup = new Map(models.map((id) => [slug(id), shipClasses[id]]));
// Recognise selected matrix families even when a hull lacks a local mesh.
const families = {
  small: [
    'aegs_avenger',
    'anvl_hornet',
    'anvl_lightning_f8c',
    'anvl_legionnaire',
    'anvl_pisces',
    'cnou_mustang',
    'espr_blade',
    'grey_basher',
    'misc_expanse',
    'mrai_fury',
    'mrai_razor',
    'rsi_aurora',
  ],
  medium: [
    'aegs_vulcan',
    'crus_spirit',
    'crus_starfighter',
    'drak_cutlass',
    'espr_stinger',
    'espr_glaive',
    'grey_shiv',
    'rsi_zeus',
  ],
  large: [
    'aegs_nautilus',
    'anvl_crucible',
    'banu_merchantman',
    'crus_genesis',
    'crus_mercury',
    'crus_hercules',
    'crus_starlifter',
    'misc_odyssey',
    'rsi_apollo',
    'rsi_arrastra',
    'rsi_constellation',
  ],
  xl: [
    'aegs_idris',
    'anvl_odin',
    'cnou_pioneer',
    'drak_kraken',
    'misc_endeavor',
    'misc_hull_d',
    'misc_hull_e',
    'rsi_orion',
  ],
};

export function shipClass(vehicle) {
  if (!vehicle) return null;
  if (typeof vehicle === 'string') vehicle = { class_name: vehicle };
  const code = String(vehicle.class_name || '')
    .trim()
    .toLowerCase();
  const direct = lookup.get(slug(code));
  if (direct) return direct;
  for (const [size, stems] of Object.entries(families)) {
    if (stems.some((stem) => code === stem || code.startsWith(stem + '_'))) return size;
  }
  const id = identify(vehicle, models);
  return shipClasses[id] || null;
}
