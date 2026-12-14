/**
 * src/utils/authSession.js
 * Strict Supabase Auth & Server-Verified Role Session Helpers:
 *   - ZERO hardcoded shared passwords
 *   - ZERO trust in client-editable JWT user_metadata.role
 *   - HR Admin & Task Leads authenticate via genuine Supabase Auth + portal_role_assignments RPC
 *   - Employees authenticate via genuine Supabase Auth + email-verified profile binding RPC
 */

const getConfiguredHrEmail = () => {
  try {
    const raw = import.meta?.env?.VITE_HR_EMAIL;
    return raw ? String(raw).trim().toLowerCase() : '';
  } catch {
    return '';
  }
};

const dedupeNonEmpty = (items = []) => {
  const out = [];
  const seen = new Set();
  for (const item of items) {
    const clean = String(item || '').trim().toLowerCase();
    if (!clean || !clean.includes('@') || seen.has(clean)) continue;
    seen.add(clean);
    out.push(clean);
  }
  return out;
};

export const resolveStaffCandidateEmails = (emailOrUsername = '') => {
  const cleanId = String(emailOrUsername || '').trim().toLowerCase();
  if (!cleanId) return [];
  if (cleanId.includes('@')) return [cleanId];

  const viteHr = getConfiguredHrEmail();
  const aliasCandidates = {
    amar: ['amar@tosbs.com', 'amartosbs@tosbs.com'],
    amartosbs: ['amar@tosbs.com', 'amartosbs@tosbs.com'],
    ruchi: ['ruchi@tosbs.com', 'ruchitosbs@tosbs.com'],
    ruchitosbs: ['ruchi@tosbs.com', 'ruchitosbs@tosbs.com'],
    riya: ['riya@tosbs.com', 'riyatosbs@tosbs.com'],
    riyatosbs: ['riya@tosbs.com', 'riyatosbs@tosbs.com'],
    hr: ['hr@tosbs.com', 'hrtosbs@tosbs.com', 'admin@tosbs.com', viteHr],
    hrtosbs: ['hrtosbs@tosbs.com', 'hr@tosbs.com', 'admin@tosbs.com', viteHr],
    admin: ['admin@tosbs.com', 'hr@tosbs.com', 'hrtosbs@tosbs.com', viteHr]
  };

  return dedupeNonEmpty(aliasCandidates[cleanId] || []);
};

const signInWithPasswordSmart = async (supabase, email, rawPassword) => {
  const exact = String(rawPassword ?? '');
  const trimmed = exact.trim();
  let res = await supabase.auth.signInWithPassword({ email, password: exact });
  if (res?.error && trimmed && trimmed !== exact) {
    const msg = String(res.error.message || '').toLowerCase();
    if (msg.includes('invalid') || msg.includes('credentials')) {
      res = await supabase.auth.signInWithPassword({ email, password: trimmed });
    }
  }
  return res;
};

/**
 * Minimal pre-login RPC wrapper: resolves login_email & lifecycle status safely
 * without opening anonymous SELECT on public.profiles.
 */
export const lookupPortalLoginTarget = async (
  supabase,
  { identifier, mode = 'email' }
) => {
  const cleanId = String(identifier || '').trim();
  if (!cleanId) return null;

  const { data, error } = await supabase.rpc('lookup_portal_login_target', {
    p_identifier: cleanId,
    p_mode: mode
  });
  if (error) {
    throw new Error(error.message || 'Unable to verify login account lookup.');
  }
  const target = Array.isArray(data) ? data[0] : data;
  return target || null;
};

const HR_ROLES = new Set(['hr', 'admin']);
const LEAD_OR_HR_ROLES = new Set([
  'hr',
  'admin',
  'lead_amar',
  'lead_ruchi',
  'lead_riya',
  'lead_hr'
]);

/**
 * Authenticates HR Admin or Task Lead strictly through Supabase Auth
 * and verifies trusted server-side role assignment via get_my_portal_role().
 */
export const establishStaffSupabaseSession = async (
  supabase,
  { emailOrUsername, password, portalScope = 'hr' }
) => {
  const cleanId = String(emailOrUsername || '').trim().toLowerCase();
  const rawPass = String(password ?? '');
  if (!cleanId || !rawPass.trim()) {
    throw new Error('Email/username and password are required.');
  }

  const candidateEmails = resolveStaffCandidateEmails(cleanId);
  if (candidateEmails.length === 0) {
    throw new Error('Please enter a valid staff email or recognized username.');
  }

  let authData = null;
  let lastAuthErr = null;
  let matchedEmail = candidateEmails[0];

  for (const candidateEmail of candidateEmails) {
    const { data, error } = await signInWithPasswordSmart(supabase, candidateEmail, rawPass);
    if (!error && data?.session) {
      authData = data;
      matchedEmail = candidateEmail;
      break;
    }
    lastAuthErr = error;
    const msg = String(error?.message || '').toLowerCase();
    // Stop trying alternative aliases if error is a real account state block rather than credentials
    if (msg.includes('confirm') || msg.includes('banned') || msg.includes('rate limit')) {
      break;
    }
  }

  if (!authData?.session) {
    throw new Error(lastAuthErr?.message || 'Invalid staff credentials.');
  }

  const { data: roleRows, error: roleErr } = await supabase.rpc('get_my_portal_role');
  if (roleErr) {
    await supabase.auth.signOut({ scope: 'local' }).catch(() => {});
    throw new Error(roleErr.message || 'Unable to verify server role assignment.');
  }

  const resolved = Array.isArray(roleRows) ? roleRows[0] : roleRows;
  const portalRole = String(resolved?.portal_role || '').toLowerCase();
  const displayName = resolved?.display_name || matchedEmail;

  if (!portalRole || portalRole === 'employee') {
    await supabase.auth.signOut({ scope: 'local' }).catch(() => {});
    throw new Error(
      `Signed into Supabase as ${authData.user?.email || matchedEmail}, but no HR/Lead entry exists in portal_role_assignments.`
    );
  }

  if (portalScope === 'hr') {
    if (!HR_ROLES.has(portalRole)) {
      await supabase.auth.signOut({ scope: 'local' }).catch(() => {});
      throw new Error('Access denied: account does not have HR Admin privileges on the server.');
    }
  } else if (portalScope === 'performance') {
    if (!LEAD_OR_HR_ROLES.has(portalRole)) {
      await supabase.auth.signOut({ scope: 'local' }).catch(() => {});
      throw new Error('Access denied: account does not have Lead or HR privileges on the server.');
    }
  }

  return {
    session: authData.session,
    user: authData.user,
    portalRole,
    displayName,
    profileId: resolved?.profile_id || null
  };
};

/**
 * Authenticates a returning employee via Supabase Auth and binds/verifies ownership
 * exclusively via server-side link_authenticated_employee_profile() RPC.
 */
export const establishEmployeeSupabaseSession = async (
  supabase,
  { email, password }
) => {
  const cleanEmail = String(email || '').trim().toLowerCase();
  const rawPassword = String(password ?? '');
  if (!cleanEmail || !rawPassword.trim()) {
    throw new Error('Email and password are required.');
  }

  const { data: authData, error: authErr } = await signInWithPasswordSmart(
    supabase,
    cleanEmail,
    rawPassword
  );

  if (authErr || !authData?.session) {
    throw new Error(authErr?.message || 'Invalid login credentials.');
  }

  const { data: linkedProfileId, error: linkErr } = await supabase.rpc('link_authenticated_employee_profile');
  if (linkErr) {
    await supabase.auth.signOut({ scope: 'local' }).catch(() => {});
    throw new Error(linkErr.message || 'Account verification failed.');
  }

  if (!linkedProfileId) {
    await supabase.auth.signOut({ scope: 'local' }).catch(() => {});
    throw new Error('No active employee profile matches this verified email address.');
  }

  return {
    session: authData.session,
    user: authData.user,
    profileId: linkedProfileId
  };
};

/**
 * Registers and claims an invited employee profile with verified email ownership
 * and a valid, single-use, unexpired invite token.
 */
export const registerAndClaimInvitedEmployee = async (
  supabase,
  { profileId, email, password, inviteToken }
) => {
  const cleanEmail = String(email || '').trim().toLowerCase();
  const cleanPassword = String(password || '');
  const cleanToken = String(inviteToken || '').trim();

  if (!profileId || !cleanEmail || !cleanPassword || !cleanToken) {
    throw new Error('Profile, email, password, and valid invitation token are required.');
  }

  let sessionResult;
  const signUpRes = await supabase.auth.signUp({
    email: cleanEmail,
    password: cleanPassword
  });

  if (signUpRes.error) {
    // Only allow sign-in fallback if the user already holds the exact Auth password
    const signInRes = await supabase.auth.signInWithPassword({
      email: cleanEmail,
      password: cleanPassword
    });
    if (signInRes.error || !signInRes.data?.session) {
      throw new Error(signUpRes.error.message || signInRes.error?.message || 'Registration failed.');
    }
    sessionResult = signInRes.data;
  } else {
    sessionResult = signUpRes.data;
    if (!sessionResult?.session) {
      throw new Error('Confirmation email sent. Please confirm your email address before claiming your profile.');
    }
  }

  const { data: claimed, error: claimErr } = await supabase.rpc('claim_employee_profile_verified', {
    p_profile_id: profileId,
    p_invite_token: cleanToken
  });

  if (claimErr || claimed !== true) {
    await supabase.auth.signOut({ scope: 'local' }).catch(() => {});
    throw new Error(claimErr?.message || 'Unable to verify and claim invited profile.');
  }

  return sessionResult;
};
