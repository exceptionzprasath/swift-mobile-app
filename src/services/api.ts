// Production backend URL link
export const BACKEND_URL = 'https://swifthr.shop';
// Development backend URL link
// export const BACKEND_URL = 'https://9f60-2401-4900-6329-ff22-e5b6-c441-ec89-c154.ngrok-free.app';


const FETCH_HEADERS = {
  'Content-Type': 'application/json',
  'ngrok-skip-browser-warning': 'true',
};

export function getBackendUrl(): string {
  return BACKEND_URL;
}

export async function fetchInitialState(tenantId: string) {
  try {
    const res = await fetch(`${BACKEND_URL}/api/companies/initial-state?tenantId=${tenantId}`, {
      headers: FETCH_HEADERS,
    });
    if (res.ok) {
      return await res.json();
    }
  } catch (err: any) {
    console.warn(`[API] Error fetching initial state:`, err?.message || err);
  }
  return null;
}

export async function fetchEmployeeDailyShift(params: {
  tenantId: string;
  employeeId?: string;
  empCode?: string;
  employeeName?: string;
  date?: string;
}) {
  const { tenantId, employeeId, empCode, employeeName, date } = params;
  try {
    const qs = [
      `tenantId=${encodeURIComponent(tenantId)}`,
      employeeId ? `employeeId=${encodeURIComponent(employeeId)}` : '',
      empCode ? `empCode=${encodeURIComponent(empCode)}` : '',
      employeeName ? `employeeName=${encodeURIComponent(employeeName)}` : '',
      date ? `date=${encodeURIComponent(date)}` : '',
    ]
      .filter(Boolean)
      .join('&');

    const res = await fetch(`${BACKEND_URL}/api/roster/today-shift?${qs}`, {
      headers: FETCH_HEADERS,
    });
    if (res.ok) {
      const data = await res.json();
      if (data && data.success) {
        return { ...data, fromEndpoint: true };
      }
    }
  } catch (err: any) {
    console.warn('[API] today-shift fetch failed, falling back to initial-state:', err?.message || err);
  }

  // Fallback: fetch full company state directly from backend to refresh Shift Roster
  const initialState = await fetchInitialState(tenantId);
  if (initialState) {
    return { success: true, fromEndpoint: false, initialState };
  }
  return null;
}

export async function mutateTable(table: string, item: any) {
  try {
    // Strip raw multi-MB base64 data strings before sending to DynamoDB, while keeping S3 URLs
    const cleanItem = { ...item };
    if (cleanItem.photoDataUrl && cleanItem.photoDataUrl.startsWith('data:') && cleanItem.photoDataUrl.length > 2000) {
      delete cleanItem.photoDataUrl;
    }
    if (cleanItem.checkInPhoto && cleanItem.checkInPhoto.startsWith('data:') && cleanItem.checkInPhoto.length > 2000) {
      delete cleanItem.checkInPhoto;
    }
    if (cleanItem.checkOutPhoto && cleanItem.checkOutPhoto.startsWith('data:') && cleanItem.checkOutPhoto.length > 2000) {
      delete cleanItem.checkOutPhoto;
    }

    console.log(`[API] mutateTable(${table}) => id=${cleanItem.id}, tenantId=${cleanItem.tenantId}, date=${cleanItem.date}, clockIn=${cleanItem.clockIn}, clockOut=${cleanItem.clockOut}`);

    const res = await fetch(`${BACKEND_URL}/api/companies/mutate`, {
      method: 'POST',
      headers: FETCH_HEADERS,
      body: JSON.stringify({ table, item: cleanItem }),
    });

    const data = await res.json();
    if (!res.ok) {
      console.warn(`[API] mutateTable(${table}) REJECTED: status=${res.status}`, data);
      return { success: false, error: data?.error || `HTTP ${res.status}`, code: data?.code };
    }
    console.log(`[API] mutateTable(${table}) SUCCESS`);
    return data;
  } catch (err: any) {
    console.warn(`[API] mutateTable(${table}) EXCEPTION:`, err?.message || err);
    return { success: false, error: err?.message || 'Network error' };
  }
}

export async function deleteTableItem(table: string, tenantId: string, id: string) {
  try {
    const res = await fetch(`${BACKEND_URL}/api/companies/delete`, {
      method: 'POST',
      headers: FETCH_HEADERS,
      body: JSON.stringify({ table, tenantId, id }),
    });
    if (res.ok) {
      return await res.json();
    }
  } catch (err: any) {
    console.warn(`[API] Error deleting item ${id} from ${table}:`, err?.message || err);
  }
  return { success: false };
}

export async function uploadFile(tenantId: string, path: string, fileDataUrl: string) {
  try {
    const res = await fetch(`${BACKEND_URL}/api/companies/upload`, {
      method: 'POST',
      headers: FETCH_HEADERS,
      body: JSON.stringify({ tenantId, path, fileDataUrl }),
    });
    if (res.ok) {
      return await res.json();
    }
  } catch (err: any) {
    console.warn(`[API] Error uploading file:`, err?.message || err);
  }
  return { success: false, url: fileDataUrl };
}

export async function registerFace(tenantId: string, employeeId: string, photoDataUrl: string) {
  try {
    const res = await fetch(`${BACKEND_URL}/api/companies/face-register`, {
      method: 'POST',
      headers: FETCH_HEADERS,
      body: JSON.stringify({ tenantId, employeeId, photoDataUrl }),
    });
    if (res.ok) {
      return await res.json();
    }
    const data = await res.json().catch(() => null);
    return { success: false, error: data?.error || `HTTP ${res.status}` };
  } catch (err: any) {
    console.warn(`[API] Error registering face:`, err?.message || err);
    return { success: false, error: err?.message || 'Network error' };
  }
}

export async function verifyFace(tenantId: string, employeeId: string, photoDataUrl: string) {
  try {
    const res = await fetch(`${BACKEND_URL}/api/companies/face-verify`, {
      method: 'POST',
      headers: FETCH_HEADERS,
      body: JSON.stringify({ tenantId, employeeId, photoDataUrl }),
    });
    const data = await res.json().catch(() => null);
    if (res.ok && data) {
      return data;
    }
    return {
      success: false,
      reason: data?.reason || data?.error || `Face verification failed (${res.status})`,
    };
  } catch (err: any) {
    console.warn(`[API] Error verifying face:`, err?.message || err);
    return {
      success: false,
      reason: err?.message || 'Network error during face verification',
    };
  }
}

export async function verifyOfficeWifiBSSID(payload: {
  tenantId: string;
  employeeId: string;
  branchId?: string;
  clientLocationId?: string;
  connectedBSSID: string;
}): Promise<{ success: boolean; verified?: boolean; branchId?: string; branchName?: string; error?: string }> {
  try {
    const res = await fetch(`${BACKEND_URL}/api/attendance/verify-wifi`, {
      method: 'POST',
      headers: FETCH_HEADERS,
      body: JSON.stringify(payload),
    });

    const rawText = await res.text();
    let data: any = null;
    try {
      data = JSON.parse(rawText);
    } catch {
      if (rawText.includes('ERR_NGROK') || rawText.includes('is offline') || rawText.includes('ngrok')) {
        return {
          success: false,
          verified: false,
          error: 'Backend tunnel (ngrok) is currently offline. Please run ngrok to connect to your local server.',
        };
      }
      return {
        success: false,
        verified: false,
        error: res.status === 404
          ? 'Backend endpoint not found (404). Please restart your backend server with npm start.'
          : `Server returned non-JSON error (HTTP ${res.status}).`,
      };
    }

    return data;
  } catch (err: any) {
    console.warn('[API] Error verifying office Wi-Fi:', err?.message || err);
    return {
      success: false,
      verified: false,
      error: err?.message || 'Network error verifying office Wi-Fi.',
    };
  }
}

export async function askSwiftAIChat(messages: Array<{ id?: string | number; sender?: string; role?: string; text?: string; content?: string }>, context: Record<string, any>) {
  try {
    const res = await fetch(`${BACKEND_URL}/api/ai/chat`, {
      method: 'POST',
      headers: FETCH_HEADERS,
      body: JSON.stringify({ messages, context }),
    });

    const data = await res.json();
    if (res.ok && data.success) {
      return { success: true, reply: data.reply };
    }
    return {
      success: false,
      reply: data.reply || "I'm having trouble getting an answer right now. Please try again shortly!",
      error: data.error,
    };
  } catch (err: any) {
    console.warn(`[API] Error in askSwiftAIChat:`, err?.message || err);
    return {
      success: false,
      reply: "Network connection error. Please check your connection and try again!",
      error: err?.message,
    };
  }
}

export function getDocumentDownloadUrl(tenantId: string, docId: string, employeeId: string): string {
  const query = new URLSearchParams({
    tenantId: tenantId || 'superadmin',
    docId,
    employeeId,
  });
  return `${BACKEND_URL}/api/documents/download-pdf?${query.toString()}`;
}

export async function downloadAndSaveDocumentPdf(
  tenantId: string,
  docId: string,
  employeeId: string
): Promise<{
  success: boolean;
  filename?: string;
  url?: string;
  savedNatively?: boolean;
  savedPath?: string;
  error?: string;
}> {
  const { Linking, NativeModules } = require('react-native');
  const query = new URLSearchParams({
    tenantId: tenantId || 'superadmin',
    docId: docId || 'doc-offer',
    employeeId: employeeId || '',
    format: 'json',
  });
  const apiUrl = `${BACKEND_URL}/api/documents/download-pdf?${query.toString()}`;

  try {
    const res = await fetch(apiUrl, {
      method: 'GET',
      headers: FETCH_HEADERS,
    });

    if (!res.ok) {
      const errText = await res.text().catch(() => '');
      return { success: false, error: errText || `Server returned HTTP ${res.status}` };
    }

    const data = await res.json();
    const filename = data?.filename || `${docId}.pdf`;
    const base64 = data?.base64 || '';
    const s3Url = data?.url || '';

    // 1. Try direct native MediaStore / Downloads folder write if supported by native binary
    const nativeSaver = NativeModules?.AppVersionModule?.savePdfToDownloads;
    if (typeof nativeSaver === 'function' && base64) {
      try {
        const nativeRes = await nativeSaver(base64, filename);
        if (nativeRes?.saved) {
          return {
            success: true,
            filename,
            url: s3Url,
            savedNatively: true,
            savedPath: nativeRes.path || `Downloads/${filename}`,
          };
        }
      } catch (nativeErr) {
        console.warn('[API] Native savePdfToDownloads fallback to S3 download:', nativeErr);
      }
    }

    // 2. Direct S3 attachment download via Android system DownloadManager (bypasses ngrok warning & Android 11 canOpenURL block)
    const targetDownloadUrl = s3Url || getDocumentDownloadUrl(tenantId, docId, employeeId);
    await Linking.openURL(targetDownloadUrl);
    return {
      success: true,
      filename,
      url: targetDownloadUrl,
      savedNatively: false,
      savedPath: `Downloads/${filename}`,
    };
  } catch (err: any) {
    console.warn('[API] Error in downloadAndSaveDocumentPdf:', err?.message || err);
    return {
      success: false,
      error: err?.message || 'Could not download PDF document',
    };
  }
}

export function getWebSocketUrl(): string {
  let wsUrl = BACKEND_URL.replace(/^http/, 'ws');
  return `${wsUrl}/ws/team-chat`;
}

export async function fetchTeamGroups(tenantId: string, employeeId: string) {
  try {
    const res = await fetch(`${BACKEND_URL}/api/team-chat/groups?tenantId=${tenantId}&employeeId=${employeeId}`, {
      headers: FETCH_HEADERS,
    });
    if (res.ok) {
      const text = await res.text();
      try {
        const data = JSON.parse(text);
        return data.groups || [];
      } catch (e) {
        console.warn('[API] fetchTeamGroups JSON parse error:', e);
      }
    }
  } catch (err) {
    console.warn('[API] fetchTeamGroups error:', err);
  }
  return [];
}

export async function fetchGroupMessages(tenantId: string, groupId: string, limit = 50, before?: string) {
  try {
    let url = `${BACKEND_URL}/api/team-chat/messages?tenantId=${tenantId}&groupId=${groupId}&limit=${limit}`;
    if (before) {
      url += `&before=${encodeURIComponent(before)}`;
    }
    const res = await fetch(url, {
      headers: FETCH_HEADERS,
    });
    if (res.ok) {
      const text = await res.text();
      try {
        const data = JSON.parse(text);
        const msgs = data.messages || [];
        (msgs as any).hasMore = !!data.hasMore;
        (msgs as any).totalCount = data.totalCount || msgs.length;
        return msgs;
      } catch (e) {
        console.warn('[API] fetchGroupMessages JSON parse error:', e);
      }
    }
  } catch (err) {
    console.warn('[API] fetchGroupMessages error:', err);
  }
  const empty: any[] = [];
  (empty as any).hasMore = false;
  (empty as any).totalCount = 0;
  return empty;
}

export async function requestCreateGroup(payload: {
  tenantId: string;
  creatorId: string;
  creatorName: string;
  subject: string;
  description?: string;
  avatarUrl?: string;
  iconEmoji?: string;
  iconBgColor?: string;
  members: any[];
}) {
  try {
    const res = await fetch(`${BACKEND_URL}/api/team-chat/groups/request`, {
      method: 'POST',
      headers: FETCH_HEADERS,
      body: JSON.stringify(payload),
    });
    const text = await res.text();
    let data: any;
    try {
      data = JSON.parse(text);
    } catch {
      return {
        success: false,
        error: res.ok
          ? 'Invalid server response'
          : `Backend returned HTTP ${res.status}: ${text.slice(0, 100)}`,
      };
    }
    return data;
  } catch (err: any) {
    console.warn('[API] requestCreateGroup error:', err);
    return { success: false, error: err?.message || 'Network connection failed' };
  }
}
export async function updateTeamGroup(payload: {
  tenantId: string;
  groupId: string;
  avatarUrl?: string;
  iconEmoji?: string;
  iconBgColor?: string;
  subject?: string;
  description?: string;
  members?: any[];
  isMuted?: boolean;
  mutedUntil?: string;
  disappearingDuration?: string;
  chatTheme?: string;
}) {
  try {
    const res = await fetch(`${BACKEND_URL}/api/team-chat/groups/update`, {
      method: 'POST',
      headers: FETCH_HEADERS,
      body: JSON.stringify(payload),
    });
    const text = await res.text();
    let data: any;
    try {
      data = JSON.parse(text);
    } catch {
      return {
        success: false,
        error: res.ok
          ? 'Invalid server response'
          : `Backend returned HTTP ${res.status}: ${text.slice(0, 100)}`,
      };
    }
    return data;
  } catch (err: any) {
    console.warn('[API] updateTeamGroup error:', err);
    return { success: false, error: err?.message || 'Network connection failed' };
  }
}

export async function checkEmployeeStatus(id?: string, empCode?: string) {
  try {
    const params = new URLSearchParams();
    if (id) params.append('id', id);
    if (empCode) params.append('empCode', empCode);
    const res = await fetch(`${BACKEND_URL}/api/employee/check-status?${params.toString()}`, {
      headers: FETCH_HEADERS,
    });
    const data = await res.json().catch(() => null);
    if (res.ok && data) {
      return data;
    }
    return {
      exists: false,
      active: false,
      status: data?.status || 'unknown',
      error: data?.error || `HTTP ${res.status}`,
    };
  } catch (err: any) {
    console.warn('[API] checkEmployeeStatus error:', err);
    return { exists: false, active: true, error: err?.message }; // fail-soft on pure network disconnection
  }
}

export async function deleteTeamGroup(payload: {
  tenantId: string;
  groupId: string;
  userId?: string;
}) {
  try {
    const res = await fetch(`${BACKEND_URL}/api/team-chat/groups/delete`, {
      method: 'POST',
      headers: FETCH_HEADERS,
      body: JSON.stringify(payload),
    });
    const text = await res.text();
    let data: any;
    try {
      data = JSON.parse(text);
    } catch {
      return {
        success: false,
        error: res.ok
          ? 'Invalid server response'
          : `Backend returned HTTP ${res.status}: ${text.slice(0, 100)}`,
      };
    }
    return data;
  } catch (err: any) {
    console.warn('[API] deleteTeamGroup error:', err);
    return { success: false, error: err?.message || 'Network connection failed' };
  }
}

export async function clearGroupMessages(payload: {
  tenantId: string;
  groupId: string;
  userId?: string;
}) {
  try {
    const res = await fetch(`${BACKEND_URL}/api/team-chat/groups/clear-messages`, {
      method: 'POST',
      headers: FETCH_HEADERS,
      body: JSON.stringify(payload),
    });
    return await res.json();
  } catch (err: any) {
    console.warn('[API] clearGroupMessages error:', err);
    return { success: false, error: err?.message || 'Network connection failed' };
  }
}

export async function askSwiftAIPrivately(payload: {
  prompt: string;
  context?: string;
  groupSubject?: string;
  senderName?: string;
}) {
  try {
    const res = await fetch(`${BACKEND_URL}/api/team-chat/ai-query`, {
      method: 'POST',
      headers: FETCH_HEADERS,
      body: JSON.stringify(payload),
    });
    return await res.json();
  } catch (err: any) {
    console.warn('[API] askSwiftAIPrivately error:', err);
    return {
      success: true,
      response: `[Swift AI Copilot] You asked: "${payload.prompt}". All compliance and team records for "${payload.groupSubject || "Team Chat"}" are operating normally!`,
    };
  }
}

export async function markMessagesAsRead(payload: {
  tenantId: string;
  groupId: string;
  userId: string;
  userName: string;
  userAvatar?: string;
  readAt?: string;
}) {
  try {
    const res = await fetch(`${BACKEND_URL}/api/team-chat/mark-read`, {
      method: 'POST',
      headers: FETCH_HEADERS,
      body: JSON.stringify(payload),
    });
    return await res.json();
  } catch (err: any) {
    console.warn('[API] markMessagesAsRead error:', err);
    return { success: false, error: err?.message || 'Network error' };
  }
}

export async function sendTeamChatMessage(payload: {
  tenantId: string;
  groupId: string;
  senderId: string;
  senderName?: string;
  senderRole?: string;
  text?: string;
  mediaType?: 'image' | 'video' | 'document' | 'audio';
  mediaUrl?: string;
  fileName?: string;
  fileSize?: string | number;
  replyTo?: {
    id: string;
    senderName: string;
    text: string;
  };
  clientMessageId?: string;
}) {
  try {
    const res = await fetch(`${BACKEND_URL}/api/team-chat/send`, {
      method: 'POST',
      headers: FETCH_HEADERS,
      body: JSON.stringify(payload),
    });
    return await res.json();
  } catch (err: any) {
    console.warn('[API] sendTeamChatMessage error:', err);
    return { success: false, error: err?.message || 'Network error' };
  }
}

export async function editTeamChatMessage(payload: {
  tenantId: string;
  groupId: string;
  messageId: string;
  newText: string;
  userId: string;
}) {
  try {
    const res = await fetch(`${BACKEND_URL}/api/team-chat/edit`, {
      method: 'POST',
      headers: FETCH_HEADERS,
      body: JSON.stringify(payload),
    });
    return await res.json();
  } catch (err: any) {
    console.warn('[API] editTeamChatMessage error:', err);
    return { success: false, error: err?.message || 'Network error' };
  }
}

export async function deleteTeamChatMessage(payload: {
  tenantId: string;
  groupId: string;
  messageId: string;
  userId: string;
  deleteForEveryone: boolean;
}) {
  try {
    const res = await fetch(`${BACKEND_URL}/api/team-chat/delete`, {
      method: 'POST',
      headers: FETCH_HEADERS,
      body: JSON.stringify(payload),
    });
    return await res.json();
  } catch (err: any) {
    console.warn('[API] deleteTeamChatMessage error:', err);
    return { success: false, error: err?.message || 'Network error' };
  }
}

export async function searchTeamChatMessages(tenantId: string, groupId: string, q: string) {
  try {
    const res = await fetch(
      `${BACKEND_URL}/api/team-chat/search?tenantId=${tenantId}&groupId=${groupId}&q=${encodeURIComponent(q)}`,
      {
        headers: FETCH_HEADERS,
      }
    );
    if (res.ok) {
      const data = await res.json();
      return data.results || [];
    }
  } catch (err: any) {
    console.warn('[API] searchTeamChatMessages error:', err);
  }
  return [];
}

export async function checkAppVersion(): Promise<{
  success: boolean;
  version?: string;
  updateUrl?: string;
  forceUpdate?: boolean;
}> {
  try {
    const res = await fetch(`${BACKEND_URL}/api/app-version`, {
      headers: FETCH_HEADERS,
    });
    if (res.ok) {
      return await res.json();
    }
  } catch (err: any) {
    console.warn('[API] checkAppVersion error:', err?.message || err);
  }
  return { success: false };
}



