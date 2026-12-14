/**
 * src/utils/authSession.js
 * Strict Supabase Auth & Server-Verified Role Session Helpers:
 *   - ZERO hardcoded shared passwords
 *   - ZERO trust in client-editable JWT user_metadata.role
 *   - HR Admin & Task Leads authenticate via genuine Supabase Auth + portal_role_assignments RPC
 *   - Employees authenticate via genuine Supabase Auth + email-verified profile binding RPC
 */

const STAFF_ALIAS_EMAILS = {
  amar: 'amar@tosbs.com',
  amartosbs: 'amar@tosbs.com',
  'amar@tosbs.com': 'amar@tosbs.com',
  ruchi: 'ruchi@tosbs.com',
  ruchitosbs: 'ruchi@tosbs.com',
  'ruchi@tosbs.com': 'ruchi@tosbs.com',
  riya: 'riya@tosbs.com',
  riyatosbs: 'riya@tosbs.com',
  'riya@tosbs.com': 'riya@tosbs.com',
  hr: 'hr@tosbs.com',
  hrtosbs: 'hr@tosbs.com',
  'hrtosbs@tosbs.com': 'hrtosbs@tosbs.com',
  admin: 'admin@tosbs.com',
  'admin@tosbs.com': 'admin@tosbs.com',
  'hr@tosbs.com': 'hr@tosbs.com'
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
  const cleanPass = String(password || '').trim();
  if (!cleanId || !cleanPass) {
    throw new Error('Email/username and password are required.');
  }

  const email = STAFF_ALIAS_EMAILS[cleanId] || cleanId;
  if (!email.includes('@')) {
    throw new Error('Please enter a valid staff email or recognized username.');
  }

  const { data: authData, error: authErr } = await supabase.auth.signInWithPassword({
    email,
    password: cleanPass
  });

  if (authErr || !authData?.session) {
    throw new Error(authErr?.message || 'Invalid staff credentials.');
  }

  const { data: roleRows, error: roleErr } = await supabase.rpc('get_my_portal_role');
  if (roleErr) {
    await supabase.auth.signOut({ scope: 'local' }).catch(() => {});
    throw new Error(roleErr.message || 'Unable to verify server role assignment.');
  }

  const resolved = Array.isArray(roleRows) ? roleRows[0] : roleRows;
  const portalRole = String(resolved?.portal_role || '').toLowerCase();
  const displayName = resolved?.display_name || email;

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
  const cleanPassword = String(password || '');
  if (!cleanEmail || !cleanPassword) {
    throw new Error('Email and password are required.');
  }

  const { data: authData, error: authErr } = await supabase.auth.signInWithPassword({
    email: cleanEmail,
    password: cleanPassword
  });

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
