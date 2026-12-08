-- ============================================================
-- Hermes V3.5 : un respo peut créer des missions pour son pôle
-- (sans attendre qu'une mission du bureau arrive sur le pôle).
-- La mission est rattachée à son pôle ; il la confie ensuite à quelqu'un du pôle.
-- À lancer après 0016. Peut être relancé sans risque.
-- ============================================================
do $$
declare v_def text;
begin
  v_def := pg_get_functiondef('public.guard_mission_write'::regproc);
  if position('respo_root_ok' in v_def) = 0 then
    v_def := replace(v_def,
      'if not public.is_org_staff(new.org_id) and not (new.is_personal and public.is_org_member(new.org_id)) then',
      'if not public.is_org_staff(new.org_id) and not (new.is_personal and public.is_org_member(new.org_id))
         and not (new.pole_id is not null and new.target_type = ''person'' and coalesce(new.is_personal, false) = false
                  and public.is_pole_respo(new.pole_id)) /* respo_root_ok */ then');
    if position('respo_root_ok' in v_def) = 0 then
      raise exception 'Le garde-fou des missions n''a pas la forme attendue : migration non appliquée';
    end if;
    execute v_def;
  end if;
end $$;

notify pgrst, 'reload schema';
