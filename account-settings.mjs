export const settingsMigration = `
  ALTER TABLE xlpm_users ADD COLUMN IF NOT EXISTS start_view TEXT NOT NULL DEFAULT 'dashboard';
  ALTER TABLE xlpm_users ADD COLUMN IF NOT EXISTS project_sort TEXT NOT NULL DEFAULT 'recent';
  ALTER TABLE xlpm_users ADD COLUMN IF NOT EXISTS auto_preview BOOLEAN NOT NULL DEFAULT true;
`;

export function validSettings(value) {
  return !!value && !Array.isArray(value) && Object.keys(value).every(key=>['startView','projectSort','autoPreview'].includes(key)) &&
    (value.autoPreview===undefined||typeof value.autoPreview==='boolean') &&
    ['dashboard', 'files-overview', 'domain-overview', 'short-links-overview'].includes(value.startView) &&
    ['recent', 'name'].includes(value.projectSort);
}

export function registerSettings(app, {pool, requireUser, wrap}) {
  const fields = 'start_view AS "startView", project_sort AS "projectSort", auto_preview AS "autoPreview"';
  app.get('/api/account/settings', requireUser, wrap(async (req, res) => {
    const result = await pool.query(`SELECT ${fields} FROM xlpm_users WHERE id=$1`, [req.user.id]);
    res.set('Cache-Control', 'no-store').json(result.rows[0]);
  }));
  app.put('/api/account/settings', requireUser, wrap(async (req, res) => {
    if (!validSettings(req.body)) return res.status(400).json({message: 'Ungültige Einstellungen.'});
    const result = await pool.query(`UPDATE xlpm_users SET start_view=$2, project_sort=$3, auto_preview=COALESCE($4::boolean,auto_preview) WHERE id=$1 RETURNING ${fields}`,
      [req.user.id, req.body.startView, req.body.projectSort, req.body.autoPreview??null]);
    res.set('Cache-Control', 'no-store').json(result.rows[0]);
  }));
}
