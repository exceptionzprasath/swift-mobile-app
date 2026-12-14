import React, { useState, useEffect, useCallback, useMemo } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TouchableOpacity,
  Dimensions,
  Modal,
  ActivityIndicator,
  Alert,
  Image,
  PermissionsAndroid,
  Platform,
  RefreshControl,
  TextInput,
  NativeModules,
} from 'react-native';
import { launchCamera } from 'react-native-image-picker';
import Geolocation from '@react-native-community/geolocation';
import { NetworkInfo } from 'react-native-network-info';
import { ThemeColors, SHADOWS } from '../theme/colors';
import { Icon } from '../components/Icon';
import { FaceRegistrationModal } from '../components/FaceRegistrationModal';
import { useAppContext, isLeavePolicyEnabled } from '../context/AppContext';
import { verifyOfficeWifiBSSID } from '../services/api';
import { resolveEmployeeShift, isShiftWorkingDay } from '../utils/shiftResolver';
import { evaluateMobileBridgedHolidays } from '../utils/holidayLeave';

const { width } = Dimensions.get('window');
const GOOGLE_MAPS_API_KEY = "AIzaSyAs3nkKoCsndZiXeV6oh0PvRLL7FpMiZ4k";

function getDistanceMeters(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const R = 6371e3; // Earth radius in meters
  const phi1 = (lat1 * Math.PI) / 180;
  const phi2 = (lat2 * Math.PI) / 180;
  const deltaPhi = ((lat2 - lat1) * Math.PI) / 180;
  const deltaLambda = ((lon2 - lon1) * Math.PI) / 180;

  const a =
    Math.sin(deltaPhi / 2) * Math.sin(deltaPhi / 2) +
    Math.cos(phi1) * Math.cos(phi2) * Math.sin(deltaLambda / 2) * Math.sin(deltaLambda / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));

  return R * c;
}

async function requestLocationPermission() {
  if (Platform.OS === 'ios') {
    return true;
  }
  try {
    const granted = await PermissionsAndroid.request(
      PermissionsAndroid.PERMISSIONS.ACCESS_FINE_LOCATION,
      {
        title: 'Location Access Required',
        message: 'SWIFT HRMS requires device location to verify if you are within your assigned branch geofence.',
        buttonNeutral: 'Ask Me Later',
        buttonNegative: 'Cancel',
        buttonPositive: 'OK',
      }
    );
    return granted === PermissionsAndroid.RESULTS.GRANTED;
  } catch (err) {
    console.warn('[Location] Permission error:', err);
    return false;
  }
}

function getCurrentLocation(): Promise<{ latitude: number; longitude: number }> {
  return new Promise((resolve, reject) => {
    Geolocation.getCurrentPosition(
      (position) => {
        resolve({
          latitude: position.coords.latitude,
          longitude: position.coords.longitude,
        });
      },
      (error) => {
        console.log('[Location] High accuracy GPS failed, trying network accuracy...', error);
        // Fallback to enableHighAccuracy: false (uses wifi/cell towers/mock coordinates)
        Geolocation.getCurrentPosition(
          (fallbackPos) => {
            resolve({
              latitude: fallbackPos.coords.latitude,
              longitude: fallbackPos.coords.longitude,
            });
          },
          (fallbackErr) => {
            reject(fallbackErr);
          },
          { enableHighAccuracy: false, timeout: 15000, maximumAge: 10000 }
        );
      },
      { enableHighAccuracy: true, timeout: 5000, maximumAge: 5000 }
    );
  });
}

interface AttendanceScreenProps {
  theme: ThemeColors;
}

export function AttendanceScreen({ theme }: AttendanceScreenProps) {
  const { currentUser, clockIn, clockOut, attendance, isClockedIn, companyConfig, refreshData, roster, holidays = [], leaves = [], applyLeave, applyUnifiedRequest } = useAppContext();
  const [activeTab, setActiveTab] = useState<'punch' | 'calendar' | 'history'>('punch');
  const [historyFilter, setHistoryFilter] = useState<'all' | 'multi' | 'ot'>('all');
  const [currentTime, setCurrentTime] = useState(new Date().toLocaleTimeString());
  const [refreshing, setRefreshing] = useState(false);

  const [selectedYear, setSelectedYear] = useState<number>(new Date().getFullYear());
  const [selectedMonth, setSelectedMonth] = useState<number>(new Date().getMonth());
  const [selectedDayDetails, setSelectedDayDetails] = useState<any | null>(null);
  const [applyModalType, setApplyModalType] = useState<'leave' | 'onduty' | 'permission' | 'regularization' | null>(null);
  const [applyForm, setApplyForm] = useState({
    category: 'Casual Leave',
    startDate: new Date().toISOString().slice(0, 10),
    endDate: new Date().toISOString().slice(0, 10),
    days: '1',
    reason: '',
    permDate: new Date().toISOString().slice(0, 10),
    permHours: '1',
    odType: 'On Duty',
    regDate: new Date().toISOString().slice(0, 10),
    regCheckIn: '09:00',
    regCheckOut: '18:00',
    regType: 'Missing Punch Correction',
  });
  const [applyLoading, setApplyLoading] = useState(false);

  const [scannerModalVisible, setScannerModalVisible] = useState(false);
  const [scanningStatus, setScanningStatus] = useState<'ready' | 'capturing' | 'verifying' | 'success' | 'failed'>('ready');
  const [resultMsg, setResultMsg] = useState('');
  const [matchScore, setMatchScore] = useState<number | null>(null);
  const [capturedImageUri, setCapturedImageUri] = useState<string | null>(null);

  // Wi-Fi BSSID Fallback & Error Categorization State
  const [lastErrorType, setLastErrorType] = useState<'NONE' | 'LOCATION_ERROR' | 'FACE_MISMATCH_ERROR' | 'NETWORK_ERROR'>('NONE');
  const [locationFailureCount, setLocationFailureCount] = useState<number>(0);
  const [isLocationVerifiedViaWifi, setIsLocationVerifiedViaWifi] = useState<boolean>(false);
  const [isVerifyingWifi, setIsVerifyingWifi] = useState<boolean>(false);

  const [userCoords, setUserCoords] = useState<{ lat: number; lng: number } | null>(null);
  const [locationLoading, setLocationLoading] = useState(false);

  const loadUserLocation = async () => {
    setLocationLoading(true);
    const hasPerm = await requestLocationPermission();
    if (hasPerm) {
      try {
        const coords = await getCurrentLocation();
        setUserCoords({ lat: coords.latitude, lng: coords.longitude });
      } catch (err) {
        console.warn('[Location] Failed to fetch user location:', err);
      }
    }
    setLocationLoading(false);
  };

  const onRefresh = useCallback(async () => {
    setRefreshing(true);
    await Promise.all([refreshData(), loadUserLocation()]);
    setRefreshing(false);
  }, [refreshData]);

  useEffect(() => {
    loadUserLocation();
    refreshData();
  }, [refreshData]);

  const branches = companyConfig?.branches || [];
  const userAssignedBranchIds: string[] = Array.isArray(currentUser?.branchIds) && currentUser.branchIds.length > 0
    ? currentUser.branchIds
    : (currentUser?.branchId ? [currentUser.branchId] : []);

  const assignedBranches = branches.filter((b: any) => userAssignedBranchIds.includes(b.id));
  const effectiveBranches = assignedBranches.length > 0 ? assignedBranches : (branches.length > 0 ? [branches[0]] : []);
  const primaryBranch = effectiveBranches.find((b: any) => b.id === currentUser?.branchId) || effectiveBranches[0];

  const branchLat = primaryBranch?.lat ?? 11.305639;
  const branchLng = primaryBranch?.lng ?? 77.703474;
  const branchRadius = primaryBranch?.radiusMeters ?? 100;
  const branchName = effectiveBranches.map((b: any) => b.name).join(', ') || primaryBranch?.name || 'Head Office';

  const todayStr = new Date().toISOString().slice(0, 10);
  const todayRoster = (roster || []).find(
    (r: any) =>
      (r.employeeId === currentUser?.id ||
        (currentUser?.empCode && (r.empCode === currentUser.empCode || r.employeeId === currentUser.empCode)) ||
        (currentUser?.name && r.employeeName === currentUser.name)) &&
      r.date === todayStr
  );

  const resolvedShift = useMemo(
    () => resolveEmployeeShift(currentUser, companyConfig, roster),
    [currentUser, companyConfig, roster]
  );
  const assignedShift = resolvedShift;
  const shiftStartStr = resolvedShift.start;
  const shiftEndStr = resolvedShift.end;
  const graceTimeSetting = resolvedShift.graceTime;
  const afternoonGraceSetting = resolvedShift.afternoonGraceTime;
  const allowHalfDayLogin = resolvedShift.allowHalfDayLogin;
  const halfDayLoginTimeStr = resolvedShift.halfDayLoginTime;

  const isRosterWeeklyOff = useMemo(() => {
    const todayDayOfWeek = new Date().getDay();
    const shiftList = companyConfig?.shifts || [];
    const empShift = shiftList.find((s: any) => s.id === currentUser?.shiftId) || shiftList.find((s: any) => s.id === 'gen') || shiftList[0];
    const isShiftDayWorking = isShiftWorkingDay(empShift, todayDayOfWeek);

    if (todayRoster) {
      const shiftIdLow = (todayRoster.shiftId || '').toLowerCase();
      const shiftNameLow = (todayRoster.shiftName || '').toLowerCase();
      const isOff = shiftIdLow === 'off' || shiftIdLow === 'wo' || shiftNameLow.includes('off') || shiftNameLow.includes('weekly');
      if (isOff && todayDayOfWeek === 6 && isShiftDayWorking && (!todayRoster.shiftName || todayRoster.shiftName === 'Weekly Off')) {
        return false;
      }
      return isOff;
    }
    if (!isShiftDayWorking) {
      return true;
    }
    const weekdayName = new Date().toLocaleDateString('en-US', { weekday: 'long' }).toLowerCase();
    if (currentUser?.weeklyOff && currentUser.weeklyOff.toLowerCase().includes(weekdayName)) {
      return true;
    }
    if (companyConfig?.weeklyOffDays && Array.isArray(companyConfig.weeklyOffDays) && companyConfig.weeklyOffDays.includes(todayDayOfWeek)) {
      return true;
    }
    if (currentUser?.shiftId === 'off' || currentUser?.shift?.toLowerCase().includes('off')) {
      return true;
    }
    return false;
  }, [todayRoster, currentUser, companyConfig]);

  const punctualityStatus = useMemo(() => {
    if (isClockedIn) {
      return {
        isAllowed: true,
        reason: 'clock_out_ready',
        message: 'Clock-out active. Verify face to punch out.',
        isAfternoonSession: false,
        unlocksAt: undefined,
        isWeeklyOff: false,
      };
    }

    const isRestDayAttendanceAllowed = Boolean(
      currentUser?.allowRestDayWorkAttendance ||
      currentUser?.attendanceProfile?.allowRestDayWorkAttendance
    );

    if (isRosterWeeklyOff) {
      if (!isRestDayAttendanceAllowed) {
        return {
          isAllowed: false,
          reason: 'roster_weekoff_restricted',
          message: 'Today is assigned as Weekly Off in the Swift Roster. Attendance punch-in is restricted as per policy.',
          isAfternoonSession: false,
          unlocksAt: undefined,
          isWeeklyOff: true,
          isRestDayWorkAllowed: false,
        };
      } else {
        return {
          isAllowed: true,
          reason: 'rest_day_work_allowed',
          message: 'Weekly Off Active — Rest Day Attendance is enabled by administrator.',
          isAfternoonSession: false,
          isLate: false,
          lateMins: 0,
          unlocksAt: undefined,
          isWeeklyOff: false,
          isRestDayWorkAllowed: true,
        };
      }
    }

    if (resolvedShift.isFlexibleGrace) {
      return {
        isAllowed: true,
        reason: 'flexible_grace',
        message: `${resolvedShift.name} Shift Active (Flexible Grace). Check-in enabled.`,
        isAfternoonSession: false,
        isLate: false,
        lateMins: 0,
        unlocksAt: undefined,
        isWeeklyOff: false,
      };
    }

    const now = new Date();
    const currentMins = now.getHours() * 60 + now.getMinutes();

    const parseTimeStrToMinutes = (s?: string): number => {
      if (!s) return -1;
      let cleaned = s.trim().replace(/[\u202F\u00A0]/g, ' ').toLowerCase();
      if (cleaned.includes('t')) {
        const part = cleaned.split('t')[1];
        if (part) cleaned = part.split('.')[0].replace('z', '').trim();
      }
      const match = cleaned.match(/^(\d{1,2}):(\d{2})(?::\d{2})?\s*(am|pm)?$/i);
      if (!match) return -1;
      let h = parseInt(match[1], 10);
      const m = parseInt(match[2], 10);
      const meridiem = match[3]?.toLowerCase();
      if (meridiem === 'pm' && h < 12) h += 12;
      if (meridiem === 'am' && h === 12) h = 0;
      return h * 60 + m;
    };

    const parsedStart = parseTimeStrToMinutes(shiftStartStr);
    const shiftStartMins = parsedStart >= 0 ? parsedStart : 540;

    const isMorningFlexible = graceTimeSetting === 'always';
    const morningGraceMins = parseInt(graceTimeSetting, 10) || 15;
    const morningCutoffMins = shiftStartMins + morningGraceMins;

    const parsedHalf = parseTimeStrToMinutes(halfDayLoginTimeStr);
    const halfDayMins = parsedHalf >= 0 ? parsedHalf : 720;

    const isAfternoonFlexible = afternoonGraceSetting === 'always';
    const afternoonGraceMins = parseInt(afternoonGraceSetting, 10) || 15;
    const afternoonCutoffMins = halfDayMins + afternoonGraceMins;

    if (currentMins < halfDayMins) {
      if (isMorningFlexible || currentMins <= morningCutoffMins) {
        const minsRemaining = isMorningFlexible ? 999 : Math.max(0, morningCutoffMins - currentMins);
        const cutoffFormatted = `${String(Math.floor(morningCutoffMins / 60)).padStart(2, '0')}:${String(morningCutoffMins % 60).padStart(2, '0')}`;
        return {
          isAllowed: true,
          reason: 'morning_grace_valid',
          message: isMorningFlexible
            ? `${resolvedShift.name} Shift Active (Flexible Grace - No cutoff).`
            : `${resolvedShift.name} Shift Active (${minsRemaining}m grace left before ${cutoffFormatted}).`,
          isAfternoonSession: false,
          isLate: false,
          lateMins: 0,
          unlocksAt: undefined,
          isWeeklyOff: false,
        };
      } else {
        const lateMins = currentMins - shiftStartMins;
        return {
          isAllowed: true,
          reason: 'morning_late',
          message: `Shift started at ${shiftStartStr}. Grace period (${morningGraceMins}m) exceeded. Check-in enabled: Marked as Late (${lateMins}m late).`,
          isAfternoonSession: false,
          isLate: true,
          lateMins,
          unlocksAt: undefined,
          isWeeklyOff: false,
        };
      }
    }

    if (currentMins >= halfDayMins) {
      const isWithinAfternoonGrace = isAfternoonFlexible || currentMins <= afternoonCutoffMins;
      const lateMins = Math.max(0, currentMins - halfDayMins);
      const minsRemaining = isAfternoonFlexible ? 999 : Math.max(0, afternoonCutoffMins - currentMins);
      const cutoffFormatted = `${String(Math.floor(afternoonCutoffMins / 60)).padStart(2, '0')}:${String(afternoonCutoffMins % 60).padStart(2, '0')}`;

      return {
        isAllowed: true,
        reason: isWithinAfternoonGrace ? 'afternoon_grace_valid' : 'afternoon_late',
        message: isWithinAfternoonGrace
          ? `Afternoon Punch Active (Half-Day Session, ${minsRemaining}m grace left before ${cutoffFormatted}).`
          : `Afternoon Session (Half-Day, Late by ${lateMins}m). Check-in enabled.`,
        isAfternoonSession: true,
        isLate: !isWithinAfternoonGrace,
        lateMins,
        unlocksAt: undefined,
        isWeeklyOff: false,
      };
    }

    return {
      isAllowed: true,
      reason: 'ok',
      message: 'Active',
      isAfternoonSession: false,
      unlocksAt: undefined,
      isWeeklyOff: false,
    };
  }, [
    isClockedIn,
    isRosterWeeklyOff,
    resolvedShift,
    shiftStartStr,
    graceTimeSetting,
    afternoonGraceSetting,
    allowHalfDayLogin,
    halfDayLoginTimeStr,
  ]);

  useEffect(() => {
    const timer = setInterval(() => {
      setCurrentTime(new Date().toLocaleTimeString());
    }, 1000);
    return () => clearInterval(timer);
  }, []);

  const [faceModalVisible, setFaceModalVisible] = useState(false);

  const isFaceEnrolled = Boolean(currentUser?.faceRegistered || (currentUser?.photoDataUrl && currentUser.photoDataUrl.startsWith('http')));

  const requestWifiAndLocationPermissions = async (): Promise<boolean> => {
    if (Platform.OS === 'android') {
      try {
        const granted = await PermissionsAndroid.request(
          PermissionsAndroid.PERMISSIONS.ACCESS_FINE_LOCATION,
          {
            title: 'Location Permission for Wi-Fi Verification',
            message: 'Android requires high accuracy location access to identify your office Wi-Fi router BSSID.',
            buttonPositive: 'Allow',
          }
        );
        return granted === PermissionsAndroid.RESULTS.GRANTED;
      } catch (e) {
        console.warn('Permission request error:', e);
        return false;
      }
    }
    return true;
  };

  const handleVerifyViaOfficeWifi = async () => {
    try {
      setIsVerifyingWifi(true);
      setResultMsg('Scanning connected office Wi-Fi network...');

      // 1. Verify permissions
      const hasPerms = await requestWifiAndLocationPermissions();
      if (!hasPerms) {
        Alert.alert(
          'Permissions Required',
          'Location and Wi-Fi permissions are required by Android to identify the router BSSID.'
        );
        setIsVerifyingWifi(false);
        return;
      }

      // 2. Safe check: verify that the native module is compiled into the APK
      if (!NativeModules?.RNNetworkInfo) {
        Alert.alert(
          'Rebuild Required for Wi-Fi Detection',
          'The newly installed native Wi-Fi library is not yet compiled into the running APK. Please stop the app and run "npm run android" in the terminal so Gradle bundles the new native code.',
          [{ text: 'OK' }]
        );
        setIsVerifyingWifi(false);
        return;
      }

      // 3. Fetch connected Wi-Fi router BSSID (Hardware MAC Address)
      const bssid = await NetworkInfo.getBSSID();

      if (!bssid || bssid === '02:00:00:00:00:00' || bssid.toLowerCase() === 'error') {
        Alert.alert(
          'Wi-Fi Not Detected',
          'Could not detect connected Wi-Fi router BSSID. Please ensure you are connected to the office Wi-Fi and device Location/GPS is turned ON.'
        );
        setIsVerifyingWifi(false);
        return;
      }

      const empId = currentUser?.id || currentUser?.empCode || 'SW001';
      const effectiveTenantId = currentUser?.tenantId || 'demo-tenant-1';
      const currentBranchId = currentUser?.branchId || effectiveBranches[0]?.id;

      // 3. Handshake with backend
      const res = await verifyOfficeWifiBSSID({
        tenantId: effectiveTenantId,
        employeeId: empId,
        branchId: currentBranchId,
        clientLocationId: currentBranchId,
        connectedBSSID: bssid,
      });

      if (res.success && res.verified) {
        // SUCCESS: Reset location failure counter & set bypass flag
        setLocationFailureCount(0);
        setIsLocationVerifiedViaWifi(true);
        setLastErrorType('NONE');
        setScanningStatus('ready');
        setResultMsg(`✅ Office Wi-Fi authenticated (${res.branchName || 'Authorized Router'}). Proceeding to face scan.`);

        Alert.alert(
          'Wi-Fi Verified',
          `Successfully authenticated with ${res.branchName || 'Office'} Wi-Fi! Tap Proceed to Face Scan to complete attendance.`,
          [
            {
              text: 'Proceed to Face Scan',
              onPress: () => {
                handleStartBiometricVerification(true);
              },
            },
          ]
        );
      } else {
        setScanningStatus('failed');
        Alert.alert(
          'Wi-Fi Verification Failed',
          res.error || 'Connected Wi-Fi does not match office router. Please connect to official office Wi-Fi.'
        );
        setResultMsg(res.error || 'Connected Wi-Fi does not match office router.');
      }
    } catch (err: any) {
      setScanningStatus('failed');
      Alert.alert('Wi-Fi Check Error', err?.message || 'Failed to read Wi-Fi network.');
      setResultMsg(err?.message || 'Failed to read Wi-Fi network.');
    } finally {
      setIsVerifyingWifi(false);
    }
  };

  const handleDirectWifiPunch = async () => {
    if (!punctualityStatus.isAllowed) return;

    if (!isFaceEnrolled) {
      Alert.alert(
        'Face Biometrics Required',
        'You have not enrolled your face biometric profile yet. Please register your face first to enable AI Face Attendance.',
        [
          { text: 'Cancel', style: 'cancel' },
          { text: 'Register Face Now', onPress: () => setFaceModalVisible(true) },
        ]
      );
      return;
    }

    setScanningStatus('verifying');
    setResultMsg('Validating connected office Wi-Fi network...');
    setMatchScore(null);
    setCapturedImageUri(null);
    setLastErrorType('NONE');
    setScannerModalVisible(true);

    await handleVerifyViaOfficeWifi();
  };

  const handleOpenScanner = () => {
    if (!isFaceEnrolled) {
      Alert.alert(
        'Face Biometrics Required',
        'You have not enrolled your face biometric profile yet. Please register your face first to enable AI Face Attendance.',
        [
          { text: 'Cancel', style: 'cancel' },
          { text: 'Register Face Now', onPress: () => setFaceModalVisible(true) },
        ]
      );
      return;
    }
    setScanningStatus('ready');
    setResultMsg('');
    setMatchScore(null);
    setCapturedImageUri(null);
    setLastErrorType('NONE');
    setScannerModalVisible(true);
  };

  const handleStartBiometricVerification = async (bypassGeofence = false) => {
    try {
      // 1. Location / Geofence Check (Skipped if verified via Wi-Fi fallback)
      const shouldVerifyLocation = !bypassGeofence && !isLocationVerifiedViaWifi && currentUser?.geofencingEnabled !== false;

      if (shouldVerifyLocation) {
        setScanningStatus('verifying');
        setResultMsg('Validating branch geofence coordinates...');
        try {
          const coords = await getCurrentLocation();
          setUserCoords({ lat: coords.latitude, lng: coords.longitude });
          const userLat = coords.latitude;
          const userLng = coords.longitude;
          let isInRange = false;
          let closestDist = 999999;
          for (const b of effectiveBranches) {
            const d = getDistanceMeters(userLat, userLng, b.lat ?? branchLat, b.lng ?? branchLng);
            if (d < closestDist) closestDist = d;
            if (d <= (b.radiusMeters ?? branchRadius)) {
              isInRange = true;
              break;
            }
          }

          if (!isInRange) {
            // LOCATION_ERROR: Increment location failure count
            const nextCount = locationFailureCount + 1;
            setLocationFailureCount(nextCount);
            setLastErrorType('LOCATION_ERROR');
            setScanningStatus('failed');
            setResultMsg(
              `Geofence verification failed (${nextCount}x). You are ${Math.round(closestDist)}m away from assigned branch boundaries (Allowed limit: ${branchRadius}m).`
            );
            return;
          } else {
            // Location passed: reset counter
            setLocationFailureCount(0);
            setLastErrorType('NONE');
          }
        } catch (locErr: any) {
          console.warn('[Location] GPS verification error:', locErr);
          const nextCount = locationFailureCount + 1;
          setLocationFailureCount(nextCount);
          setLastErrorType('LOCATION_ERROR');
          setScanningStatus('failed');
          setResultMsg('Could not verify GPS coordinates. Please ensure High Accuracy Location / GPS is enabled on your device.');
          return;
        }
      }

      // 2. Launch Camera for Face Capture
      setScanningStatus('capturing');
      setResultMsg('Launching front camera...');

      const result = await launchCamera({
        mediaType: 'photo',
        cameraType: 'front',
        quality: 0.8,
        includeBase64: true,
      });

      if (result.didCancel || !result.assets || result.assets.length === 0) {
        setScanningStatus('ready');
        setResultMsg('Biometric capture cancelled.');
        return;
      }

      const asset = result.assets[0];
      setCapturedImageUri(asset.uri || null);

      let photoDataUrl = asset.base64
        ? `data:${asset.type || 'image/jpeg'};base64,${asset.base64}`
        : asset.uri || '';

      setScanningStatus('verifying');
      setResultMsg('Transmitting biometric packet to AWS Rekognition engine...');

      // 3. Process Clock-in / Clock-out
      const verificationTag = isLocationVerifiedViaWifi ? 'VERIFIED_VIA_WIFI' : 'GEOFENCE';
      let clockResult: any;

      if (isClockedIn) {
        clockResult = await clockOut(photoDataUrl, verificationTag);
      } else {
        clockResult = await clockIn(photoDataUrl, verificationTag);
      }

      if (clockResult && clockResult.success) {
        setLastErrorType('NONE');
        setLocationFailureCount(0);
        setIsLocationVerifiedViaWifi(false); // Reset session flag
        setScanningStatus('success');
        setMatchScore(clockResult.similarity || 99.4);
        setResultMsg(
          isClockedIn
            ? `Clock-out logged successfully (${verificationTag}). Shift completed. Facial Confidence: ${(clockResult.similarity || 99.4).toFixed(1)}%`
            : `Clock-in authenticated successfully (${verificationTag}). Have a productive day! Facial Confidence: ${(clockResult.similarity || 99.4).toFixed(1)}%`
        );
        setTimeout(() => {
          setScannerModalVisible(false);
        }, 2200);
      } else {
        // FACE_MISMATCH_ERROR: DO NOT increment locationFailureCount
        setLastErrorType('FACE_MISMATCH_ERROR');
        setScanningStatus('failed');
        setResultMsg(
          clockResult?.reason ||
            'Face did not match registered biometric profile. Please align face clearly in good lighting and try again.'
        );
      }
    } catch (err: any) {
      setScanningStatus('failed');
      setResultMsg(err?.message || 'Biometric verification error. Please check network connection.');
    }
  };

  const userLogs = attendance.filter(
    (a) => a.employeeId === currentUser?.id || (currentUser?.empCode && a.empCode === currentUser.empCode) || a.employeeName === currentUser?.name
  );

  const todayDateNum = new Date().getDate();
  const todayMonthNum = new Date().getMonth();
  const todayYearNum = new Date().getFullYear();

  const monthNames = [
    'January', 'February', 'March', 'April', 'May', 'June',
    'July', 'August', 'September', 'October', 'November', 'December'
  ];

  const handlePrevMonth = () => {
    if (selectedMonth === 0) {
      setSelectedMonth(11);
      setSelectedYear((y) => y - 1);
    } else {
      setSelectedMonth((m) => m - 1);
    }
  };

  const handleNextMonth = () => {
    if (selectedMonth === 11) {
      setSelectedMonth(0);
      setSelectedYear((y) => y + 1);
    } else {
      setSelectedMonth((m) => m + 1);
    }
  };

  const handleTodayMonth = () => {
    setSelectedYear(todayYearNum);
    setSelectedMonth(todayMonthNum);
  };

  const parseTimeToMinutes = (timeStr?: string): number => {
    if (!timeStr) return -1;
    let clean = timeStr.trim();
    if (clean.includes('T')) {
      const part = clean.split('T')[1];
      if (part) clean = part.split('.')[0].replace('Z', '').trim();
    }
    // Normalize unicode whitespace (e.g., narrow non-breaking space U+202F, non-breaking space U+00A0)
    clean = clean.replace(/[\u202F\u00A0]/g, ' ');

    const ampmMatch = clean.match(/(\d{1,2}):(\d{2})(?::\d{2})?\s*(AM|PM)?/i);
    if (!ampmMatch) return -1;
    let h = parseInt(ampmMatch[1], 10);
    const m = parseInt(ampmMatch[2], 10);
    const mer = (ampmMatch[3] || '').toUpperCase();
    if (mer === 'PM' && h < 12) h += 12;
    if (mer === 'AM' && h === 12) h = 0;
    return h * 60 + m;
  };

  const format12Hour = (timeStr?: string): string => {
    if (!timeStr) return '';
    let clean = timeStr.trim();
    if (clean.includes('T')) {
      const part = clean.split('T')[1];
      if (part) clean = part.split('.')[0].replace('Z', '').trim();
    }
    // Normalize unicode whitespace
    clean = clean.replace(/[\u202F\u00A0]/g, ' ');

    // Match times with explicit AM/PM (case-insensitive, e.g. "08:28 pm", "8:28 PM", "8:28:00 AM")
    const ampmMatch = clean.match(/^(\d{1,2}):(\d{2})(?::\d{2})?\s*(AM|PM)$/i);
    if (ampmMatch) {
      let h = parseInt(ampmMatch[1], 10);
      const m = ampmMatch[2];
      const mer = ampmMatch[3].toUpperCase();
      if (h === 0) h = 12;
      else if (h > 12) h = h % 12 || 12;
      return `${String(h).padStart(2, '0')}:${m} ${mer}`;
    }

    // Match 24-hour time or time without AM/PM like "20:28" or "08:28"
    const match24 = clean.match(/^(\d{1,2}):(\d{2})(?::\d{2})?$/);
    if (match24) {
      let h = parseInt(match24[1], 10);
      const m = match24[2];
      const mer = h >= 12 ? 'PM' : 'AM';
      if (h > 12) h -= 12;
      if (h === 0) h = 12;
      return `${String(h).padStart(2, '0')}:${m} ${mer}`;
    }

    return clean;
  };

  const daysInSelectedMonthCount = new Date(selectedYear, selectedMonth + 1, 0).getDate();
  const firstDayOfWeek = new Date(selectedYear, selectedMonth, 1).getDay();

  const bridgedHolidayMap = useMemo(
    () =>
      evaluateMobileBridgedHolidays({
        companyConfig,
        user: currentUser,
        leaves,
        holidays,
        roster,
        includePending: false,
      }).bridgedDates,
    [companyConfig, currentUser, leaves, holidays, roster]
  );

  const userApprovedLeaves = useMemo(() => {
    return (leaves || []).filter((l: any) => {
      const matchId = l.employeeId === currentUser?.id;
      const matchCode = currentUser?.empCode && (l.employeeId === currentUser.empCode || l.empCode === currentUser.empCode);
      const matchName = currentUser?.name && l.employeeName && l.employeeName.trim().toLowerCase() === currentUser.name.trim().toLowerCase();
      const isApproved = String(l.status || '').trim().toLowerCase() === 'approved';
      return (matchId || matchCode || matchName) && isApproved;
    });
  }, [leaves, currentUser]);

  const monthDaysList = useMemo(() => {
    const todayStr = `${todayYearNum}-${String(todayMonthNum + 1).padStart(2, '0')}-${String(todayDateNum).padStart(2, '0')}`;
    return Array.from({ length: daysInSelectedMonthCount }, (_, i) => {
      const dayNum = i + 1;
      const dateStr = `${selectedYear}-${String(selectedMonth + 1).padStart(2, '0')}-${String(dayNum).padStart(2, '0')}`;
      const dayOfWeek = new Date(selectedYear, selectedMonth, dayNum).getDay();
      const existingRec = userLogs.find((a) => a.date === dateStr);
      const rosterEntry = (roster || []).find((r: any) => (r.employeeId === currentUser?.id || r.empCode === currentUser?.empCode) && r.date === dateStr);
      const holidayEntry = (holidays || []).find((h: any) => h.date === dateStr);
      const leaveEntry = (leaves || []).find((l: any) => {
        const matchId = l.employeeId === currentUser?.id;
        const matchCode = currentUser?.empCode && (l.employeeId === currentUser.empCode || l.empCode === currentUser.empCode);
        const matchName = currentUser?.name && l.employeeName && l.employeeName.trim().toLowerCase() === currentUser.name.trim().toLowerCase();
        const isApproved = String(l.status || '').trim().toLowerCase() === 'approved';
        if (!(matchId || matchCode || matchName) || !isApproved) return false;
        const sDate = l.startDate ? String(l.startDate).split('(')[0].split('to')[0].trim() : '';
        const eDate = l.endDate ? String(l.endDate).split('(')[0].split('to')[0].trim() : sDate;
        if (sDate.includes('-') && eDate.includes('-') && sDate.length === 10) {
          return dateStr >= sDate && dateStr <= eDate;
        }
        const sD = new Date(sDate);
        const eD = new Date(eDate);
        if (!isNaN(sD.getTime()) && !isNaN(eD.getTime())) {
          const curD = new Date(dateStr);
          return curD >= sD && curD <= eD;
        }
        return false;
      });
      const shiftList = companyConfig?.shifts || [];
      const empShiftObj = shiftList.find((s: any) => s.id === currentUser?.shiftId) || shiftList.find((s: any) => s.id === 'gen') || shiftList[0];
      const isWeekoff = rosterEntry
        ? (rosterEntry.shiftId === 'off' && !(dayOfWeek === 6 && isShiftWorkingDay(empShiftObj, 6) && (!rosterEntry.shiftName || rosterEntry.shiftName === 'Weekly Off')))
        : !isShiftWorkingDay(empShiftObj, dayOfWeek);
      const shiftName = rosterEntry?.shiftName || assignedShift.name || 'General Shift 4.30';
      const shiftStart = rosterEntry?.shiftStart || assignedShift.start || '09:00';
      const shiftEnd = rosterEntry?.shiftEnd || assignedShift.end || '16:30';
      const shiftStartMins = parseTimeToMinutes(shiftStart);
      const shiftEndMins = parseTimeToMinutes(shiftEnd);
      const targetDurationMins = shiftStartMins >= 0 && shiftEndMins >= 0 ? (shiftEndMins - shiftStartMins) : 450;
      
      const graceSetting = rosterEntry?.graceTime || currentUser?.graceTime || assignedShift.graceTime || '15';
      const morningGraceMins = graceSetting === 'always' ? 9999 : (parseInt(graceSetting, 10) || 15);
      const morningCutoffMins = shiftStartMins >= 0 ? shiftStartMins + morningGraceMins : -1;

      let inMins = -1, outMins = -1, effectiveMins = 0, earlyComingMins = 0, lateComingMins = 0, excessStayMins = 0, shortfallMins = 0, timingsStr = '--';
      let isLateBeyondGrace = false;
      let isEarlyCheckout = false;
      let earlyCheckoutMins = 0;

      const punchMinuteMap = new Map<number, string>();
      const addCandidatePunch = (raw?: string) => {
        if (!raw) return;
        const trimmed = String(raw).trim();
        if (!trimmed) return;
        const isSyntheticAuto =
          trimmed === '22:00' &&
          Boolean(existingRec?.isAutoClosed || existingRec?.isMissedCheckout || (existingRec as any)?.autoCloseReason);
        if (isSyntheticAuto) return;
        const mins = parseTimeToMinutes(trimmed);
        if (mins < 0) return;
        if (!punchMinuteMap.has(mins)) punchMinuteMap.set(mins, trimmed);
      };
      if (existingRec) {
        if (Array.isArray((existingRec as any).punches)) {
          (existingRec as any).punches.forEach((p: any) => {
            const t = typeof p === 'string' ? p : p?.time;
            addCandidatePunch(t);
          });
        }
        addCandidatePunch(existingRec.clockIn || existingRec.checkIn);
        addCandidatePunch(existingRec.clockOut || existingRec.checkOut);
      }
      const rawPunches = Array.from(punchMinuteMap.entries())
        .sort((a, b) => a[0] - b[0])
        .map(([, t]) => t);
      const isFiloCompany = Boolean((companyConfig as any)?.firstInLastOutEnabled);
      const useFirstLastMobile = isFiloCompany && rawPunches.length >= 2;
      const rawIn = !existingRec
        ? undefined
        : useFirstLastMobile
        ? rawPunches[0]
        : existingRec.clockIn || existingRec.checkIn || rawPunches[0];
      const rawOut = !existingRec
        ? undefined
        : useFirstLastMobile
        ? rawPunches[rawPunches.length - 1]
        : existingRec.clockOut || existingRec.checkOut || (rawPunches.length >= 2 ? rawPunches[rawPunches.length - 1] : undefined);
      const bridgedEntry = !rawIn ? bridgedHolidayMap.get(dateStr) : undefined;
      const isSyntheticOut = Boolean(rawOut === '22:00' && Boolean(existingRec?.isAutoClosed || existingRec?.isMissedCheckout || (existingRec as any)?.autoCloseReason));
      const effectiveOutClean = rawOut && !isSyntheticOut && !existingRec?.isMissedCheckout ? rawOut : undefined;
      let liveElapsedMins = 0;
      if (dateStr === todayStr && rawIn && !effectiveOutClean && inMins >= 0) {
        const curDate = new Date();
        const nowMins = curDate.getHours() * 60 + curDate.getMinutes();
        liveElapsedMins = nowMins >= inMins ? nowMins - inMins : (nowMins + 1440 - inMins);
      }

      if (existingRec && rawIn) {
        inMins = parseTimeToMinutes(rawIn);
        const inFmt = format12Hour(rawIn);

        // Calculate early arrival vs late check-in against scheduled shift start and grace cutoff
        if (shiftStartMins >= 0 && inMins >= 0) {
          if (inMins < shiftStartMins) {
            earlyComingMins = shiftStartMins - inMins;
          } else if (inMins > shiftStartMins) {
            lateComingMins = inMins - shiftStartMins;
          }
          if (morningCutoffMins >= 0 && inMins > morningCutoffMins) {
            isLateBeyondGrace = true;
          }
        }
        if (existingRec.punctuality === 'late' || existingRec.status === 'late') {
          isLateBeyondGrace = true;
          if (lateComingMins === 0 && existingRec.lateBy) {
            lateComingMins = existingRec.lateBy;
          }
        }

        const isSynthetic22 = rawOut === '22:00' && Boolean(existingRec.isAutoClosed || existingRec.isMissedCheckout || (existingRec as any).autoCloseReason);
        const hasActualOut = Boolean(rawOut) && !isSynthetic22 && !existingRec.isMissedCheckout;

        if (hasActualOut) {
          outMins = parseTimeToMinutes(rawOut);
          let outFmt = format12Hour(rawOut);

          // Correct 12-hour ambiguity: If check-in was in the morning (< 12:00 PM),
          // and out time parsed to before in-time (e.g. 08:28 AM < 09:51 AM),
          // but adding 12 hours gives a valid afternoon/evening out-time (20:28 = 08:28 PM):
          if (inMins >= 0 && inMins < 720 && outMins >= 0 && outMins < inMins && (outMins + 720) < 1440) {
            outMins += 720;
            if (/AM/i.test(outFmt)) {
              outFmt = outFmt.replace(/AM/i, 'PM');
            } else {
              const h = Math.floor(outMins / 60);
              const m = outMins % 60;
              const displayH = h > 12 ? h - 12 : h === 0 ? 12 : h;
              outFmt = `${String(displayH).padStart(2, '0')}:${String(m).padStart(2, '0')} PM`;
            }
          }

          timingsStr = `${inFmt} - ${outFmt}`;
          if (inMins >= 0 && outMins >= 0) {
            let diff = outMins - inMins;
            if (diff < 0) diff += 24 * 60;
            effectiveMins = diff;
            if (diff > targetDurationMins) excessStayMins = diff - targetDurationMins;
            else if (shiftEndMins >= 0 && outMins > shiftEndMins) excessStayMins = outMins - shiftEndMins;
            if (diff < targetDurationMins) shortfallMins = targetDurationMins - diff;
          }

          // Check if checked out before allocated shift end time
          if (shiftEndMins >= 0 && outMins >= 0 && outMins < shiftEndMins) {
            isEarlyCheckout = true;
            earlyCheckoutMins = shiftEndMins - outMins;
          }
        } else {
          const isToday = dateStr === todayStr;
          const currentHour = new Date().getHours();
          const isMissedCheckoutPastCutoff = !isToday || currentHour >= 22 || Boolean(existingRec.isAutoClosed || existingRec.isMissedCheckout || isSynthetic22);
          if (isMissedCheckoutPastCutoff) {
            isEarlyCheckout = true;
            timingsStr = `${inFmt} - Missed Out`;
          } else {
            timingsStr = `${inFmt} - Active`;
          }
        }
      } else if (bridgedEntry) {
        timingsStr = `${bridgedEntry.leaveType} (Bridged Holiday)`;
      } else if (leaveEntry) {
        timingsStr = leaveEntry.type || 'On Leave';
      } else if (holidayEntry) {
        timingsStr = holidayEntry.name || 'Holiday';
      } else if (isWeekoff) {
        timingsStr = 'Weekoff';
      }

      const formatMinsToHHMM = (mins: number) => `${String(Math.floor(mins / 60)).padStart(2, '0')}:${String(mins % 60).padStart(2, '0')}`;
      
      const isPastDay = dateStr < todayStr;

      let primaryStatus: 'weekoff' | 'holiday' | 'leave' | 'absent_late' | 'absent_early' | 'absent_both' | 'absent_unmarked' | 'present' | 'active' | 'none' = 'none';
      if (bridgedEntry) {
        primaryStatus = 'leave';
      } else if (isWeekoff) {
        primaryStatus = 'weekoff';
      } else if (holidayEntry) {
        primaryStatus = 'holiday';
      } else if (leaveEntry) {
        primaryStatus = 'leave';
      } else if (existingRec?.regularized || existingRec?.status === 'present') {
        primaryStatus = 'present';
      } else if (rawIn) {
        const isPostShift = shiftEndMins >= 0 && inMins >= shiftEndMins;
        if (existingRec?.status === 'absent' || isPostShift) {
          primaryStatus = 'absent_unmarked';
        } else if ((existingRec?.status as any) === 'half-day' || existingRec?.status === 'halfday') {
          primaryStatus = 'absent_late';
        } else if (isLateBeyondGrace) {
          // Check if employee has an approved permission for this date
          const matchingPermission = (userApprovedLeaves || []).find((l: any) =>
            (l.type?.toLowerCase().includes('permission') || l.type?.toLowerCase().includes('short')) &&
            dateStr >= (l.startDate || l.from || '') &&
            dateStr <= (l.endDate || l.to || '')
          );

          if (matchingPermission) {
            const permConfig = (companyConfig as any)?.permissionTypes?.[0] || { maxHours: 2, maxRequestsPerMonth: 2, paid: true };
            const monthPrefix = dateStr.slice(0, 7);
            const monthPerms = (userApprovedLeaves || []).filter((l: any) =>
              (l.type?.toLowerCase().includes('permission') || l.type?.toLowerCase().includes('short')) &&
              (l.startDate || l.from || '').startsWith(monthPrefix)
            );
            const usedPermHours = monthPerms.reduce((sum: number, l: any) => sum + (parseFloat(l.days) || parseFloat(l.hours) || 1), 0);
            const isPaidWithinQuota = permConfig.paid !== false && usedPermHours <= (permConfig.maxHours || 2) && monthPerms.length <= (permConfig.maxRequestsPerMonth || 2);

            if (isPaidWithinQuota) {
              primaryStatus = 'present';
              timingsStr = `${timingsStr} (Permission Applied)`;
            } else {
              primaryStatus = 'absent_late';
              timingsStr = `${timingsStr} (LOP - Perm Quota Exceeded)`;
            }
          } else if (isEarlyCheckout) {
            primaryStatus = 'absent_both';
          } else {
            primaryStatus = 'absent_late';
          }
        } else if (isEarlyCheckout) {
          primaryStatus = 'absent_early';
        } else {
          primaryStatus = 'present';
        }
      } else if (isPastDay) {
        primaryStatus = 'absent_unmarked';
      }

      return {
        day: dayNum,
        dateStr,
        dayOfWeek,
        shiftName,
        shiftStart,
        shiftEnd,
        graceSetting,
        morningGraceMins,
        timingsStr,
        isWeekoff,
        holidayEntry,
        leaveEntry,
        existingRec,
        primaryStatus,
        isLateBeyondGrace,
        isEarlyCheckout,
        earlyCheckoutMins,
        effectiveHoursStr: effectiveMins > 0 ? formatMinsToHHMM(effectiveMins) : null,
        earlyComingStr: earlyComingMins > 0 ? formatMinsToHHMM(earlyComingMins) : null,
        lateComingStr: (lateComingMins > 0 || isLateBeyondGrace) ? (lateComingMins > 0 ? formatMinsToHHMM(lateComingMins) : 'Late') : null,
        earlyOutStr: earlyCheckoutMins > 0 ? formatMinsToHHMM(earlyCheckoutMins) : null,
        excessStayStr: (existingRec?.otHours && Number(existingRec.otHours) > 0) ? `+${existingRec.otHours} hrs` : (excessStayMins > 0 ? formatMinsToHHMM(excessStayMins) : null),
        shortfallStr: shortfallMins > 0 ? formatMinsToHHMM(shortfallMins) : null,
        effectiveMins,
        earlyComingMins,
        lateComingMins,
        excessStayMins,
        shortfallMins,
        allPunches: rawPunches,
        effectiveIn: rawIn,
        effectiveOut: effectiveOutClean,
        liveElapsedMins,
        usedFirstInLastOut: isFiloCompany && rawPunches.length > 2,
        ignoredIntermediateCount: isFiloCompany && rawPunches.length > 2 ? rawPunches.length - 2 : 0,
        hasValidation: Boolean(existingRec?.faceVerified || rawOut || existingRec?.regularized),
      };
    });
  }, [selectedYear, selectedMonth, userLogs, roster, holidays, leaves, currentUser, assignedShift, companyConfig, bridgedHolidayMap, userApprovedLeaves, daysInSelectedMonthCount, todayYearNum, todayMonthNum, todayDateNum]);

  const calendarWeeks = useMemo(() => {
    const padBefore = firstDayOfWeek; // 0: Sun, 1: Mon, ..., 6: Sat
    const cells: ((typeof monthDaysList)[0] | null)[] = [];

    for (let i = 0; i < padBefore; i++) {
      cells.push(null);
    }
    for (const dayItem of monthDaysList) {
      cells.push(dayItem);
    }
    while (cells.length % 7 !== 0) {
      cells.push(null);
    }

    const weeks: ((typeof monthDaysList)[0] | null)[][] = [];
    for (let i = 0; i < cells.length; i += 7) {
      weeks.push(cells.slice(i, i + 7));
    }
    return weeks;
  }, [firstDayOfWeek, monthDaysList]);

  const monthlyMetrics = useMemo(() => {
    let totalExcessMins = 0, totalShortfallMins = 0, presentCount = 0, totalOtHours = 0;
    monthDaysList.forEach((d) => {
      totalExcessMins += d.excessStayMins;
      totalShortfallMins += d.shortfallMins;
      if (d.existingRec?.status === 'present' || d.effectiveMins > 0) presentCount += 1;
      if (d.excessStayMins > 0) totalOtHours += d.excessStayMins / 60;
    });
    const formatDuration = (m: number) => {
      const absM = Math.abs(m);
      const str = `${String(Math.floor(absM / 60)).padStart(2, '0')}:${String(absM % 60).padStart(2, '0')}`;
      return m < 0 ? `-${str}` : str;
    };
    return { excessStay: formatDuration(totalExcessMins), shortfall: formatDuration(totalShortfallMins), difference: formatDuration(totalExcessMins - totalShortfallMins), presentCount, totalOtHours: Math.round(totalOtHours * 10) / 10 };
  }, [monthDaysList]);

  const historyDayEntries = useMemo(() => {
    const withPunches = monthDaysList
      .filter((d) => d.allPunches.length > 0 || Boolean(d.existingRec))
      .sort((a, b) => b.dateStr.localeCompare(a.dateStr));
    const totalWorkedMins = withPunches.reduce((sum, d) => sum + (d.effectiveMins || 0), 0);
    const totalPunchCount = withPunches.reduce((sum, d) => sum + d.allPunches.length, 0);
    const filtered =
      historyFilter === 'multi'
        ? withPunches.filter((d) => d.allPunches.length > 2)
        : historyFilter === 'ot'
        ? withPunches.filter((d) => (d.existingRec?.otHours && Number(d.existingRec.otHours) > 0) || d.excessStayMins > 0)
        : withPunches;
    return {
      all: withPunches,
      filtered,
      totalWorkedMins,
      totalPunchCount,
    };
  }, [monthDaysList, historyFilter]);

  // Dynamic Leave Types from company settings (backend config)
  const isPaidLeaveEligible = currentUser?.leaveApplyEligible !== false;
  const configuredLeaveTypes = useMemo(() => {
    if (!isPaidLeaveEligible) {
      return [{ id: 'lop', name: 'Loss of Pay (LOP)', days: 0, paid: false }];
    }
    const rawTypes: any[] = companyConfig?.leaveTypes || [];
    const filtered = rawTypes.filter(
      (lt: any) =>
        !lt.name?.toLowerCase().includes('permission') &&
        !lt.name?.toLowerCase().includes('short')
    );
    const baseTypes = filtered.length > 0 ? [...filtered] : [
      { id: 'cl', name: 'Casual Leave', days: 12, paid: true },
      { id: 'sl', name: 'Sick Leave', days: 8, paid: true },
      { id: 'el', name: 'Earned Leave', days: 15, paid: true },
    ];
    const types = baseTypes.filter((lt: any) => {
      const idOrName = lt.code || lt.id || lt.name || '';
      const isLop = String(idOrName).toLowerCase().includes('lop') || String(lt.name || '').toLowerCase().includes('loss');
      if (isLop) return true;
      return lt.enabled !== false && isLeavePolicyEnabled(companyConfig, idOrName);
    });
    if (!types.some((t) => t.name?.toLowerCase().includes('loss') || t.name?.toLowerCase().includes('lop'))) {
      types.push({ id: 'lop', name: 'Loss of Pay (LOP)', days: 0, paid: false });
    }
    return types;
  }, [companyConfig, isPaidLeaveEligible]);

  // Dynamic leave balances from backend settings & approved leave records
  const dynamicLeaveRows = useMemo(() => {
    const rows = configuredLeaveTypes.map((lt: any) => {
      const isLop = (lt.id || '').toLowerCase() === 'lop' || (lt.name || '').toLowerCase().includes('loss') || (lt.name || '').toLowerCase().includes('lop');
      const code = String(lt.code || lt.id).toUpperCase();
      const codeAlias = code === 'CL' ? 'CL' : code === 'SL' ? 'SL' : code === 'EL' ? 'EL' : (lt.name?.toLowerCase().includes('casual') ? 'CL' : lt.name?.toLowerCase().includes('sick') ? 'SL' : lt.name?.toLowerCase().includes('earned') ? 'EL' : code);
      const customBal = currentUser?.leaveBalances?.[codeAlias] !== undefined ? Number(currentUser.leaveBalances[codeAlias]) : undefined;
      const defaultOpening = isLop ? 0 : (typeof lt.days === 'number' ? lt.days : (parseFloat(lt.days) || 0));
      const credit = isLop ? 0 : (typeof lt.credit === 'number' ? lt.credit : 0);
      const used = userApprovedLeaves
        .filter((l: any) => {
          const lType = (l.type || '').toLowerCase();
          if (isLop) {
            return lType.includes('loss') || lType.includes('lop');
          }
          const targetName = (lt.name || '').toLowerCase();
          const targetId = (lt.id || '').toLowerCase();
          return lType.includes(targetName) || lType === targetId;
        })
        .reduce((sum: number, l: any) => sum + (parseFloat(l.days) || 1), 0);
      const opening = isLop ? 0 : (customBal !== undefined ? Math.max(customBal + used, defaultOpening) : defaultOpening);
      const balance = isLop ? 0 : (customBal !== undefined ? Math.max(0, customBal) : Math.max(0, opening + credit - used));
      return {
        id: lt.id,
        name: lt.name,
        opening,
        credit,
        used,
        balance,
      };
    });

    const hasLop = rows.some((r) => (r.id || '').toLowerCase() === 'lop' || r.name.toLowerCase().includes('loss') || r.name.toLowerCase().includes('lop'));
    if (!hasLop) {
      const usedLOP = userApprovedLeaves
        .filter((l: any) => (l.type || '').toLowerCase().includes('loss') || (l.type || '').toLowerCase().includes('lop'))
        .reduce((sum: number, l: any) => sum + (parseFloat(l.days) || 1), 0);
      rows.push({
        id: 'lop',
        name: 'Loss of Pay (LOP)',
        opening: 0,
        credit: 0,
        used: usedLOP,
        balance: 0,
      });
    }

    return rows;
  }, [configuredLeaveTypes, userApprovedLeaves, currentUser?.leaveBalances]);

  // Dynamic Permission Types from company settings (backend config)
  const configuredPermissionTypes = useMemo(() => {
    const permTypes: any[] = (companyConfig as any)?.permissionTypes || [];
    if (permTypes.length > 0) return permTypes;
    const leavePerm = (companyConfig as any)?.leaveTypes?.find((lt: any) =>
      lt.name?.toLowerCase().includes('permission')
    );
    if (leavePerm) {
      return [
        {
          id: leavePerm.id || 'perm-std',
          name: leavePerm.name || 'Standard Permission',
          maxHours: leavePerm.permissionHours || 2,
          period: leavePerm.permissionPeriod || 'month',
          maxRequestsPerMonth: 2,
          paid: true,
        },
      ];
    }
    return [
      {
        id: 'perm-std',
        name: 'Standard Permission',
        maxHours: 2,
        period: 'month',
        maxRequestsPerMonth: 2,
        paid: true,
      },
    ];
  }, [companyConfig]);

  // Compute permission metrics for the selected month / active period
  const dynamicPermissionRows = useMemo(() => {
    const permLeaves = userApprovedLeaves.filter((l: any) => {
      const type = (l.type || '').toLowerCase();
      if (!type.includes('permission')) return false;
      const refDate = l.startDate || l.endDate || l.createdAt;
      if (!refDate) return true;
      const cleanStr = String(refDate).split('(')[0].split('-')[0].trim();
      const d = new Date(cleanStr);
      if (isNaN(d.getTime())) return true;
      return d.getFullYear() === selectedYear && d.getMonth() === selectedMonth;
    });

    return configuredPermissionTypes.map((pt: any) => {
      const maxHours = pt.maxHours ?? 2;
      const maxRequests = pt.maxRequestsPerMonth ?? 2;

      const usedHours = permLeaves.reduce((sum: number, l: any) => {
        const val = parseFloat(String(l.days || '1').replace(/[^\d.]/g, '')) || 1;
        return sum + val;
      }, 0);
      const usedRequests = permLeaves.length;
      const balanceHours = Math.max(0, maxHours - usedHours);
      const balanceRequests = Math.max(0, maxRequests - usedRequests);

      return {
        id: pt.id,
        name: pt.name || 'Standard Permission',
        maxHours,
        maxRequests,
        usedHours,
        usedRequests,
        balanceHours,
        balanceRequests,
      };
    });
  }, [configuredPermissionTypes, userApprovedLeaves, selectedYear, selectedMonth]);

  const handleQuickApplySubmit = async () => {
    if (!applyModalType) return;
    setApplyLoading(true);
    try {
      if (applyModalType === 'regularization') {
        if (!applyForm.regDate.trim()) {
          Alert.alert('Required', 'Please enter the date (YYYY-MM-DD) for regularization.');
          setApplyLoading(false);
          return;
        }
        if (!applyForm.reason.trim()) {
          Alert.alert('Required', 'Please provide a reason for your attendance regularization request.');
          setApplyLoading(false);
          return;
        }
        const regRes = await applyUnifiedRequest({
          category: 'attendance',
          workflowId: 'att-missing-punch',
          type: applyForm.regType || 'Missing Punch Correction',
          title: `${applyForm.regType || 'Attendance Regularization'}: ${applyForm.regDate.trim()}`,
          amountOrDays: '1 Day',
          date: applyForm.regDate.trim(),
          details: `Date: ${applyForm.regDate.trim()} • Shift Time: ${applyForm.regCheckIn || '09:00'} - ${applyForm.regCheckOut || '18:00'}`,
          reason: applyForm.reason.trim(),
          notes: 'Upon approval, attendance will automatically be marked Present. If rejected, it remains Absent.',
          metadata: {
            date: applyForm.regDate.trim(),
            punchDate: applyForm.regDate.trim(),
            checkIn: applyForm.regCheckIn.trim() || '09:00',
            checkOut: applyForm.regCheckOut.trim() || '18:00',
            targetStatus: 'present',
            regularizationType: applyForm.regType,
          },
        });
        if (regRes.success) {
          Alert.alert(
            'Regularization Submitted',
            `Your request for ${applyForm.regDate.trim()} is pending approval. Attendance will automatically be marked Present if approved (and remain unchanged if rejected).`
          );
          setApplyForm((prev) => ({ ...prev, reason: '' }));
          setApplyModalType(null);
          refreshData();
        } else {
          Alert.alert('Submission Failed', regRes.error || 'Could not submit attendance regularization request.');
        }
        return;
      }

      const res = await applyLeave({
        type: applyModalType === 'leave' ? applyForm.category : 'Permission',
        startDate: applyModalType === 'permission' ? applyForm.permDate : applyForm.startDate,
        endDate: applyModalType === 'permission' ? applyForm.permDate : applyForm.endDate,
        days: applyModalType === 'permission' ? `${applyForm.permHours}h` : applyForm.days,
        reason: applyForm.reason || 'Requested from Attendance Calendar',
        status: 'Pending',
      });
      if (res.success) {
        Alert.alert('Submitted', 'Request submitted for approval.');
        setApplyModalType(null);
        refreshData();
      } else {
        Alert.alert('Application Rejected', res.error || 'Submission failed.');
      }
    } catch (err: any) {
      Alert.alert('Error', err?.message || 'Submission error');
    } finally {
      setApplyLoading(false);
    }
  };

  const matchedMobShift = ((companyConfig as any)?.shifts || []).find((s: any) => s.id === assignedShift?.id || s.id === currentUser?.shiftId) || (companyConfig as any)?.shifts?.[0];
  const mobStdDays = Number(matchedMobShift?.workingDaysPerMonth ?? companyConfig?.workingDaysPerMonth ?? 26) || 26;
  const mobStdHours = Number(matchedMobShift?.workingHours ?? (companyConfig as any)?.workingHoursPerDay ?? 8) || 8;
  const mobOtMult = Number((companyConfig as any)?.otMultiplier ?? 2) || 2;
  const otTotalBonusPay = monthlyMetrics.totalOtHours * ((currentUser?.fixedSalary ?? currentUser?.basic ?? 0) / (mobStdDays * mobStdHours)) * mobOtMult;

  return (
    <View style={[styles.container, { backgroundColor: theme.bg }]}>
      <View style={[styles.tabToggleRow, { backgroundColor: theme.inputBg }]}>
        <TouchableOpacity style={[styles.subTab, activeTab === 'punch' && { backgroundColor: theme.primary }]} onPress={() => setActiveTab('punch')}>
          <Text numberOfLines={1} style={[styles.subTabText, { color: theme.textMuted }, activeTab === 'punch' && { color: '#ffffff' }]}>Face Punch</Text>
        </TouchableOpacity>
        <TouchableOpacity style={[styles.subTab, activeTab === 'calendar' && { backgroundColor: theme.primary }]} onPress={() => setActiveTab('calendar')}>
          <Text numberOfLines={1} style={[styles.subTabText, { color: theme.textMuted }, activeTab === 'calendar' && { color: '#ffffff' }]}>Calendar & OT</Text>
        </TouchableOpacity>
        <TouchableOpacity
          style={[styles.subTab, { flexDirection: 'row', justifyContent: 'center', gap: 4 }, activeTab === 'history' && { backgroundColor: theme.primary }]}
          onPress={() => setActiveTab('history')}
        >
          <Icon name="history" size={13} color={activeTab === 'history' ? '#ffffff' : theme.textMuted} />
          <Text numberOfLines={1} style={[styles.subTabText, { color: theme.textMuted }, activeTab === 'history' && { color: '#ffffff' }]}>History</Text>
        </TouchableOpacity>
      </View>

      <ScrollView contentContainerStyle={styles.content} refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} colors={[theme.primary]} tintColor={theme.primary} />}>
        {activeTab === 'punch' ? (
          <View>
            <View style={[styles.clockCard, { backgroundColor: theme.card, borderColor: theme.cardBorder }]}>
              <Text style={[styles.clockTime, { color: theme.textPrimary }]}>{currentTime}</Text>
              <Text style={[styles.clockDate, { color: theme.textMuted }]}>{new Date().toLocaleDateString('en-US', { weekday: 'long', year: 'numeric', month: 'long', day: 'numeric' })}</Text>
              <View style={[styles.geofenceChip, { backgroundColor: theme.tealSoft }]}>
                <Icon name="location" size={12} color={theme.primary} />
                <Text style={[styles.geofenceText, { color: theme.primary }]}>🏢 Branch: {branchName} • Range: {branchRadius}m</Text>
              </View>
            </View>

            <View style={[styles.scannerCard, { backgroundColor: theme.card, borderColor: theme.cardBorder }]}>
              {/* Shift Detail Pill */}
              <View
                style={[
                  styles.shiftInfoCard,
                  {
                    backgroundColor: theme.isDark ? '#0f172a' : '#f0fdf4',
                    borderColor: theme.isDark ? '#1e293b' : '#bbf7d0',
                  },
                ]}
              >
                <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, flex: 1 }}>
                    <View style={[styles.shiftIconBox, { backgroundColor: theme.isDark ? '#14532d50' : '#dcfce7' }]}>
                      <Icon name="clock" size={17} color="#16a34a" />
                    </View>
                    <View style={{ flex: 1 }}>
                      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                        <Text style={[styles.shiftCardTitle, { color: theme.textPrimary }]}>
                          {resolvedShift.name} Shift
                        </Text>
                        {resolvedShift.isFromRoster && (
                          <View style={styles.rosterBadge}>
                            <Text style={styles.rosterBadgeText}>ROSTER</Text>
                          </View>
                        )}
                      </View>
                      <Text style={[styles.shiftCardTimings, { color: theme.textMuted }]}>
                        Timings: {resolvedShift.start} – {resolvedShift.end}
                      </Text>
                    </View>
                  </View>
                  <View
                    style={[
                      styles.shiftGraceBadge,
                      {
                        backgroundColor: resolvedShift.isFlexibleGrace
                          ? (theme.isDark ? '#16653440' : '#dcfce7')
                          : (theme.isDark ? '#1e293b' : '#f1f5f9'),
                      },
                    ]}
                  >
                    <Text
                      style={[
                        styles.shiftGraceText,
                        { color: resolvedShift.isFlexibleGrace ? '#16a34a' : theme.textMuted },
                      ]}
                    >
                      {resolvedShift.isFlexibleGrace ? 'Flexible Grace' : `Grace: ${resolvedShift.graceTime}m`}
                    </Text>
                  </View>
                </View>
              </View>

              {punctualityStatus.isWeeklyOff && (
                <View
                  style={{
                    backgroundColor: '#fef3c7',
                    borderColor: '#f59e0b',
                    borderWidth: 1,
                    borderRadius: 14,
                    padding: 14,
                    marginBottom: 14,
                    flexDirection: 'row',
                    alignItems: 'center',
                    gap: 12,
                  }}
                >
                  <View
                    style={{
                      width: 38,
                      height: 38,
                      borderRadius: 19,
                      backgroundColor: '#fde68a',
                      alignItems: 'center',
                      justifyContent: 'center',
                    }}
                  >
                    <Icon name="coffee" size={20} color="#d97706" />
                  </View>
                  <View style={{ flex: 1 }}>
                    <Text style={{ fontSize: 13, fontWeight: '800', color: '#92400e' }}>
                      Swift Roster: Weekly Off
                    </Text>
                    <Text style={{ fontSize: 11, color: '#b45309', marginTop: 2, lineHeight: 16 }}>
                      Today is assigned as your Weekly Off in the Swift Roster. Attendance punch-in is restricted as per company policy.
                    </Text>
                  </View>
                </View>
              )}

              {/* Rest Day Work Enabled Banner */}
              {punctualityStatus.isRestDayWorkAllowed && !isClockedIn && (
                <View
                  style={{
                    backgroundColor: theme.isDark ? 'rgba(16, 185, 129, 0.15)' : '#ecfdf5',
                    borderColor: '#10b981',
                    borderWidth: 1,
                    borderRadius: 14,
                    padding: 14,
                    marginBottom: 14,
                    flexDirection: 'row',
                    alignItems: 'center',
                    gap: 12,
                  }}
                >
                  <View
                    style={{
                      width: 38,
                      height: 38,
                      borderRadius: 19,
                      backgroundColor: theme.isDark ? 'rgba(16, 185, 129, 0.25)' : '#d1fae5',
                      alignItems: 'center',
                      justifyContent: 'center',
                    }}
                  >
                    <Icon name="check" size={20} color="#059669" />
                  </View>
                  <View style={{ flex: 1 }}>
                    <Text style={{ fontSize: 13, fontWeight: '800', color: theme.isDark ? '#34d399' : '#065f46' }}>
                      Weekly Off • Rest Day Work Enabled
                    </Text>
                    <Text style={{ fontSize: 11, color: theme.isDark ? '#6ee7b7' : '#047857', marginTop: 2, lineHeight: 16 }}>
                      Today is your scheduled Weekly Off. Your administrator has authorized you to mark attendance for Rest Day Work.
                    </Text>
                  </View>
                </View>
              )}

              {/* Late Arrival Alert Banner */}
              {punctualityStatus.isLate && !isClockedIn && (
                <View
                  style={{
                    backgroundColor: theme.isDark ? 'rgba(234, 88, 12, 0.15)' : '#fff7ed',
                    borderColor: '#ea580c',
                    borderWidth: 1,
                    borderRadius: 14,
                    padding: 14,
                    marginBottom: 14,
                    flexDirection: 'row',
                    alignItems: 'center',
                    gap: 12,
                  }}
                >
                  <View
                    style={{
                      width: 38,
                      height: 38,
                      borderRadius: 19,
                      backgroundColor: '#ffedd5',
                      alignItems: 'center',
                      justifyContent: 'center',
                    }}
                  >
                    <Icon name="clock" size={20} color="#ea580c" />
                  </View>
                  <View style={{ flex: 1 }}>
                    <Text style={{ fontSize: 13, fontWeight: '800', color: '#c2410c' }}>
                      Late Check-In Active ({punctualityStatus.lateMins}m Late)
                    </Text>
                    <Text style={{ fontSize: 11, color: '#9a3412', marginTop: 2, lineHeight: 16 }}>
                      {punctualityStatus.message} Total working hours will be calculated dynamically from your check-in to check-out timestamps.
                    </Text>
                  </View>
                </View>
              )}

              {/* Biometric Face Enrollment Status / Quick Action Pill */}
              <TouchableOpacity
                style={[
                  styles.faceEnrollPill,
                  {
                    backgroundColor: isFaceEnrolled
                      ? (theme.isDark ? 'rgba(16, 185, 129, 0.12)' : '#f0fdf4')
                      : (theme.isDark ? 'rgba(239, 68, 68, 0.12)' : '#fef2f2'),
                    borderColor: isFaceEnrolled
                      ? (theme.isDark ? 'rgba(16, 185, 129, 0.35)' : '#86efac')
                      : (theme.isDark ? 'rgba(239, 68, 68, 0.35)' : '#fca5a5'),
                  },
                ]}
                onPress={() => setFaceModalVisible(true)}
                activeOpacity={0.8}
              >
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, flex: 1 }}>
                  <View
                    style={[
                      styles.pillIconBadge,
                      {
                        backgroundColor: isFaceEnrolled
                          ? (theme.isDark ? 'rgba(16, 185, 129, 0.25)' : '#dcfce7')
                          : (theme.isDark ? 'rgba(239, 68, 68, 0.22)' : '#fee2e2'),
                      },
                    ]}
                  >
                    <Icon name="camera" size={15} color={isFaceEnrolled ? '#16a34a' : '#dc2626'} />
                  </View>
                  <View style={{ flex: 1 }}>
                    <Text style={[styles.faceEnrollPillTitle, { color: isFaceEnrolled ? (theme.isDark ? '#4ade80' : '#15803d') : (theme.isDark ? '#fca5a5' : '#dc2626') }]}>
                      {isFaceEnrolled ? 'Biometric Face ID Enrolled ✓' : 'Face Biometrics Pending ⚠️'}
                    </Text>
                    <Text style={[styles.faceEnrollPillSub, { color: theme.textMuted }]}>
                      {isFaceEnrolled ? 'Tap to update or re-enroll selfie' : 'Tap to register your face for 1-tap check-in'}
                    </Text>
                  </View>
                </View>
                <View
                  style={[
                    styles.pillActionArrow,
                    {
                      backgroundColor: isFaceEnrolled
                        ? (theme.isDark ? 'rgba(16, 185, 129, 0.2)' : '#dcfce7')
                        : (theme.isDark ? 'rgba(239, 68, 68, 0.2)' : '#fee2e2'),
                    },
                  ]}
                >
                  <Icon name="chevron-right" size={12} color={isFaceEnrolled ? '#16a34a' : '#dc2626'} />
                </View>
              </TouchableOpacity>

              <View style={[styles.cameraBox, { backgroundColor: theme.inputBg, borderColor: theme.cardBorder }]}>
                <View style={styles.faceGuide}>
                  <View style={[styles.faceOvalFrame, { borderColor: theme.primary }]}>
                    <Icon name="camera" size={32} color={theme.primary} />
                  </View>
                  <Text style={[styles.empTagText, { color: theme.textPrimary }]}>{currentUser?.empCode || 'SW001'} • {currentUser?.name || 'Employee'}</Text>
                  <Text style={[styles.scannerStatusText, { color: theme.textMuted }]}>
                    {isClockedIn
                      ? '🟢 Shift active. Punch out.'
                      : punctualityStatus.isRestDayWorkAllowed
                      ? '🟢 Weekly Off • Rest Day Attendance Enabled. Biometric punch active.'
                      : punctualityStatus.isWeeklyOff
                      ? '🏖️ Swift Roster: Today is Weekly Off (Check-in restricted).'
                      : punctualityStatus.isLate
                      ? `🟠 Late Check-in (${punctualityStatus.lateMins}m late). Biometric punch active.`
                      : punctualityStatus.isAfternoonSession
                      ? '🌓 Afternoon Session (Half-Day). Biometric punch active.'
                      : 'Biometric AI face matching ready.'}
                  </Text>
                </View>
              </View>
              <TouchableOpacity
                style={[
                  styles.actionBtn,
                  {
                    backgroundColor: !punctualityStatus.isAllowed
                      ? punctualityStatus.isWeeklyOff
                        ? '#f59e0b20'
                        : theme.cardBorder
                      : isClockedIn
                      ? theme.danger
                      : punctualityStatus.isLate
                      ? '#ea580c'
                      : theme.primary,
                    borderWidth: punctualityStatus.isWeeklyOff ? 1 : 0,
                    borderColor: punctualityStatus.isWeeklyOff ? '#f59e0b' : 'transparent',
                  },
                ]}
                onPress={handleOpenScanner}
                disabled={!punctualityStatus.isAllowed}
              >
                <Icon
                  name={isClockedIn ? 'cross' : punctualityStatus.isWeeklyOff ? 'lock' : 'camera'}
                  size={18}
                  color={punctualityStatus.isWeeklyOff ? '#d97706' : '#ffffff'}
                />
                <Text
                  style={[
                    styles.actionBtnText,
                    punctualityStatus.isWeeklyOff && { color: '#d97706' },
                  ]}
                >
                  {punctualityStatus.isWeeklyOff
                    ? 'Check-In Restricted (Weekly Off)'
                    : isClockedIn
                    ? 'Verify Face to Punch Out'
                    : punctualityStatus.isRestDayWorkAllowed
                    ? 'Verify Face to Punch In (Rest Day Work)'
                    : punctualityStatus.isLate
                    ? `Verify Face to Punch In (Late • ${punctualityStatus.lateMins}m)`
                    : punctualityStatus.isAfternoonSession
                    ? 'Verify Face to Punch In (Half-Day)'
                    : 'Verify Face to Punch In'}
                </Text>
              </TouchableOpacity>

              {/* Direct Office Wi-Fi punch button below Verify Face button */}
              <TouchableOpacity
                style={[
                  styles.actionBtn,
                  {
                    backgroundColor: theme.isDark ? '#1e293b' : '#f8fafc',
                    borderColor: theme.primary,
                    borderWidth: 1.5,
                    marginTop: 10,
                    opacity: !punctualityStatus.isAllowed ? 0.6 : 1,
                  },
                ]}
                onPress={handleDirectWifiPunch}
                disabled={!punctualityStatus.isAllowed || isVerifyingWifi}
              >
                {isVerifyingWifi ? (
                  <ActivityIndicator size="small" color={theme.primary} />
                ) : (
                  <>
                    <Icon name="wifi" size={18} color={theme.primary} />
                    <Text style={[styles.actionBtnText, { color: theme.primary }]}>
                      {isClockedIn
                        ? 'Verify via Office Wi-Fi to Punch Out'
                        : punctualityStatus.isRestDayWorkAllowed
                        ? 'Verify via Office Wi-Fi to Punch In (Rest Day Work)'
                        : 'Verify via Office Wi-Fi to Punch In'}
                    </Text>
                  </>
                )}
              </TouchableOpacity>
            </View>
          </View>
        ) : activeTab === 'calendar' ? (
          <View>
            {/* Quick Apply Action Row */}
            <View style={[styles.applyHeaderCard, { backgroundColor: theme.card, borderColor: theme.cardBorder }]}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                <Icon name="sparkles" size={16} color={theme.primary} />
                <Text style={[styles.applyCardTitle, { color: theme.textPrimary }]}>Quick Apply</Text>
              </View>
              <View style={styles.applyActionButtonsRow}>
                <TouchableOpacity
                  style={[styles.applyBtn, { backgroundColor: '#3b82f6' }]}
                  onPress={() => {
                    setApplyForm((prev) => ({
                      ...prev,
                      category: configuredLeaveTypes[0]?.name || 'Loss of Pay (LOP)',
                    }));
                    setApplyModalType('leave');
                  }}
                >
                  <Text style={styles.applyBtnText}>
                    {isPaidLeaveEligible ? 'Apply Leave' : 'Apply LOP Leave'}
                  </Text>
                </TouchableOpacity>
                {isPaidLeaveEligible && (
                  <TouchableOpacity
                    style={[styles.applyBtn, { backgroundColor: theme.primary }]}
                    onPress={() => setApplyModalType('permission')}
                  >
                    <Text style={styles.applyBtnText}>Apply Permission</Text>
                  </TouchableOpacity>
                )}
                <TouchableOpacity
                  style={[styles.applyBtn, { backgroundColor: '#059669' }]}
                  onPress={() => {
                    setApplyForm((prev) => ({
                      ...prev,
                      regDate: new Date().toISOString().slice(0, 10),
                      regCheckIn: assignedShift?.start || '09:00',
                      regCheckOut: assignedShift?.end || '18:00',
                      reason: '',
                    }));
                    setApplyModalType('regularization');
                  }}
                >
                  <Text style={styles.applyBtnText}>Regularize</Text>
                </TouchableOpacity>

              </View>
            </View>

            <View style={[styles.walletMonthHeader, { backgroundColor: theme.card, borderColor: theme.cardBorder }]}>
              <TouchableOpacity style={styles.monthNavBtn} onPress={handlePrevMonth}><Icon name="chevron-left" size={16} color={theme.primary} /></TouchableOpacity>
              <TouchableOpacity style={[styles.todayChip, { backgroundColor: theme.inputBg }]} onPress={handleTodayMonth}><Text style={[styles.todayChipText, { color: theme.textPrimary }]}>Today</Text></TouchableOpacity>
              <Text style={[styles.walletMonthTitle, { color: '#2563eb' }]}>{monthNames[selectedMonth]} {selectedYear}</Text>
              <TouchableOpacity style={styles.monthNavBtn} onPress={onRefresh}><Icon name="sparkles" size={14} color={theme.primary} /></TouchableOpacity>
              <TouchableOpacity style={styles.monthNavBtn} onPress={handleNextMonth}><Icon name="chevron-right" size={16} color={theme.primary} /></TouchableOpacity>
            </View>

            {/* Calendar Month Grid Cards */}
            <View style={[styles.calendarGridContainer, { backgroundColor: theme.card, borderColor: theme.cardBorder }]}>
              {/* Aligned Weekday Header Row */}
              <View style={[styles.weekdayHeaderRow, { backgroundColor: theme.inputBg }]}>
                {['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].map((dayName, idx) => (
                  <View key={idx} style={styles.weekdayCell}>
                    <Text style={[styles.weekdayCellText, { color: idx === 0 || idx === 6 ? '#ef4444' : theme.textPrimary }]}>
                      {dayName}
                    </Text>
                  </View>
                ))}
              </View>

              {/* Aligned 7-Day Week Rows */}
              {calendarWeeks.map((week, wIdx) => (
                <View key={`week-${wIdx}`} style={styles.calendarWeekRow}>
                  {week.map((item, dIdx) => {
                    if (!item) {
                      return (
                        <View
                          key={`pad-${wIdx}-${dIdx}`}
                          style={[styles.walletDayCard, styles.walletDayCardPad]}
                        />
                      );
                    }

                    const isCurrentDay =
                      item.day === todayDateNum &&
                      selectedMonth === todayMonthNum &&
                      selectedYear === todayYearNum;

                    return (
                      <TouchableOpacity
                        key={item.day}
                        style={[
                          styles.walletDayCard,
                          {
                            borderColor: isCurrentDay ? theme.primary : theme.cardBorder,
                            borderWidth: isCurrentDay ? 1.5 : 0.5,
                            backgroundColor: isCurrentDay ? theme.tealSoft : theme.card,
                          },
                        ]}
                        onPress={() => setSelectedDayDetails(item)}
                        activeOpacity={0.7}
                      >
                        <View style={styles.dayCardTopRow}>
                          <Text style={[styles.dayCardNumText, isCurrentDay && { color: theme.primary, fontWeight: '900' }]}>
                            {item.day}
                          </Text>
                        </View>

                        <View style={styles.shiftNamePill}>
                          <Text style={styles.shiftNamePillText} numberOfLines={1}>
                            {item.shiftName}
                          </Text>
                        </View>

                        {/* Primary Status Banner Pill */}
                        {item.primaryStatus === 'weekoff' ? (
                          <View style={[styles.statusBadgePill, { backgroundColor: theme.primary }]}>
                            <Text style={styles.statusBadgePillText}>Weekoff</Text>
                          </View>
                        ) : item.primaryStatus === 'holiday' ? (
                          <View style={[styles.statusBadgePill, { backgroundColor: theme.cyan }]}>
                            <Text style={styles.statusBadgePillText} numberOfLines={1}>
                              {item.holidayEntry?.name || 'Holiday'}
                            </Text>
                          </View>
                        ) : item.primaryStatus === 'leave' ? (
                          <View style={[styles.statusBadgePill, { backgroundColor: theme.accent }]}>
                            <Text style={styles.statusBadgePillText} numberOfLines={1}>
                              {item.leaveEntry?.type || 'Leave'}
                            </Text>
                          </View>
                        ) : item.primaryStatus === 'absent_both' ? (
                          <View style={[styles.statusBadgePill, { backgroundColor: '#ef4444' }]}>
                            <Text style={styles.statusBadgePillText}>Absent</Text>
                          </View>
                        ) : item.primaryStatus === 'absent_late' ? (
                          <View style={[styles.statusBadgePill, { backgroundColor: '#ea580c' }]}>
                            <Text style={styles.statusBadgePillText}>Half Day</Text>
                          </View>
                        ) : item.primaryStatus === 'absent_early' ? (
                          <View style={[styles.statusBadgePill, { backgroundColor: '#ea580c' }]}>
                            <Text style={styles.statusBadgePillText}>Half Day</Text>
                          </View>
                        ) : item.primaryStatus === 'absent_unmarked' ? (
                          <View style={[styles.statusBadgePill, { backgroundColor: '#ef4444' }]}>
                            <Text style={styles.statusBadgePillText}>Absent</Text>
                          </View>
                        ) : item.primaryStatus === 'present' ? (
                          <View style={[styles.statusBadgePill, { backgroundColor: '#10b981' }]}>
                            <Text style={styles.statusBadgePillText}>Present</Text>
                          </View>
                        ) : null}

                        {/* Timings / Session tag */}
                        <View style={[styles.timingsPill, { backgroundColor: theme.inputBg }]}>
                          <Text style={[styles.timingsPillText, { color: theme.textSecondary }]} numberOfLines={1}>
                            {item.timingsStr}
                          </Text>
                        </View>

                        {/* Late check-in tag */}
                        {item.lateComingStr && (
                          <View style={[styles.statusBadgePill, { backgroundColor: '#f97316' }]}>
                            <Text style={styles.statusBadgePillText}>
                              Late: {item.lateComingStr}
                            </Text>
                          </View>
                        )}

                        {/* Early checkout tag */}
                        {item.earlyOutStr && (
                          <View style={[styles.statusBadgePill, { backgroundColor: '#ea580c' }]}>
                            <Text style={styles.statusBadgePillText}>
                              Early Out: {item.earlyOutStr}
                            </Text>
                          </View>
                        )}

                        {/* Effective Work Time */}
                        {item.effectiveHoursStr && (
                          <View style={[styles.statusBadgePill, { backgroundColor: '#059669' }]}>
                            <Text style={styles.statusBadgePillText}>
                              Work: {item.effectiveHoursStr}
                            </Text>
                          </View>
                        )}

                        {/* Early In Arrival */}
                        {item.earlyComingStr && !item.lateComingStr && (
                          <View style={[styles.statusBadgePill, { backgroundColor: theme.primary }]}>
                            <Text style={styles.statusBadgePillText}>
                              Early In: {item.earlyComingStr}
                            </Text>
                          </View>
                        )}

                        {/* Excess Stay / Overtime */}
                        {item.excessStayStr && (
                          <View style={[styles.statusBadgePill, { backgroundColor: '#6366f1' }]}>
                            <Text style={styles.statusBadgePillText}>
                              OT: {item.excessStayStr}
                            </Text>
                          </View>
                        )}
                      </TouchableOpacity>
                    );
                  })}
                </View>
              ))}
            </View>

            {/* MONTHLY DETAILS SECTION */}
            <Text style={[styles.sectionHeader, { color: theme.primary, marginTop: 18, marginBottom: 8 }]}>
              Monthly Details
            </Text>

            {/* 1. Short Fall Table */}
            <View style={[styles.detailsCard, { backgroundColor: theme.card, borderColor: theme.cardBorder }]}>
              <Text style={[styles.detailsCardSubTitle, { color: theme.textPrimary }]}>Short fall</Text>
              <View style={[styles.tableHeaderRow, { backgroundColor: theme.inputBg }]}>
                <Text style={[styles.tableHeaderCell, { flex: 1 }]}>ExcessStay</Text>
                <Text style={[styles.tableHeaderCell, { flex: 1 }]}>Shortfall</Text>
                <Text style={[styles.tableHeaderCell, { flex: 1 }]}>Difference</Text>
              </View>
              <View style={styles.tableDataRow}>
                <Text style={[styles.tableDataCell, { flex: 1, color: theme.primary, fontWeight: '800' }]}>
                  {monthlyMetrics.excessStay}
                </Text>

                <Text style={[styles.tableDataCell, { flex: 1, color: '#ef4444', fontWeight: '800' }]}>
                  {monthlyMetrics.shortfall}
                </Text>
                <Text style={[styles.tableDataCell, { flex: 1, color: '#16a34a', fontWeight: '800' }]}>
                  {monthlyMetrics.difference}
                </Text>
              </View>
            </View>

            {/* 2. Leave Quota & Balances Table (Dynamic from Backend Policy Settings) */}
            <View style={[styles.detailsCard, { backgroundColor: theme.card, borderColor: theme.cardBorder, marginTop: 12 }]}>
              <Text style={[styles.detailsCardSubTitle, { color: theme.textPrimary }]}>Leave Policy & Balances</Text>
              <View style={[styles.tableHeaderRow, { backgroundColor: theme.inputBg }]}>
                <Text style={[styles.tableHeaderCell, { flex: 2, textAlign: 'left' }]}>Leave Type</Text>
                <Text style={[styles.tableHeaderCell, { flex: 1 }]}>Opening</Text>
                <Text style={[styles.tableHeaderCell, { flex: 1 }]}>Credit</Text>
                <Text style={[styles.tableHeaderCell, { flex: 1 }]}>Used</Text>
                <Text style={[styles.tableHeaderCell, { flex: 1 }]}>Balance</Text>
              </View>
              {dynamicLeaveRows.map((row, rIdx) => (
                <View key={`leave-row-${row.id || 'row'}-${rIdx}`} style={[styles.tableDataRow, rIdx % 2 === 1 && { backgroundColor: theme.inputBg }]}>
                  <Text style={[styles.tableDataCell, { flex: 2, textAlign: 'left', fontWeight: '700' }]}>{row.name}</Text>
                  <Text style={[styles.tableDataCell, { flex: 1 }]}>{row.opening}</Text>
                  <Text style={[styles.tableDataCell, { flex: 1 }]}>{row.credit}</Text>
                  <Text style={[styles.tableDataCell, { flex: 1, color: row.used > 0 ? '#ef4444' : theme.textMuted }]}>{row.used}</Text>
                  <Text style={[styles.tableDataCell, { flex: 1, fontWeight: '800', color: theme.primary }]}>{row.balance}</Text>
                </View>
              ))}
            </View>

            {/* 3. Permission Details Table (Dynamic from Backend Policy Settings) */}
            <View style={[styles.detailsCard, { backgroundColor: theme.card, borderColor: theme.cardBorder, marginTop: 12 }]}>
              <Text style={[styles.detailsCardSubTitle, { color: theme.textPrimary }]}>Permission Details</Text>
              <View style={[styles.tableHeaderRow, { backgroundColor: theme.inputBg }]}>
                <Text style={[styles.tableHeaderCell, { flex: 2, textAlign: 'left' }]}>Permission Type</Text>
                <Text style={[styles.tableHeaderCell, { flex: 1.2 }]}>Quota</Text>
                <Text style={[styles.tableHeaderCell, { flex: 1 }]}>Used</Text>
                <Text style={[styles.tableHeaderCell, { flex: 1.2 }]}>Balance</Text>
              </View>
              {dynamicPermissionRows.map((row, rIdx) => (
                <View key={`perm-row-${row.id || 'row'}-${rIdx}`} style={[styles.tableDataRow, rIdx % 2 === 1 && { backgroundColor: theme.inputBg }]}>
                  <Text style={[styles.tableDataCell, { flex: 2, textAlign: 'left', fontWeight: '700' }]}>{row.name}</Text>
                  <Text style={[styles.tableDataCell, { flex: 1.2 }]}>{row.maxHours}h ({row.maxRequests} req)</Text>
                  <Text style={[styles.tableDataCell, { flex: 1, color: row.usedHours > 0 ? '#ef4444' : theme.textMuted }]}>{row.usedHours}h ({row.usedRequests})</Text>
                  <Text style={[styles.tableDataCell, { flex: 1.2, fontWeight: '800', color: theme.primary }]}>{row.balanceHours}h left</Text>
                </View>
              ))}
            </View>

            {/* Overtime & Shift Summary Report */}
            <Text style={[styles.sectionHeader, { color: theme.textPrimary, marginTop: 16 }]}>
              Overtime Calculation Report
            </Text>
            <View style={[styles.otReportCard, { backgroundColor: theme.tealSoft, borderColor: theme.primaryLight }]}>
              <View style={styles.otRow}>
                <Text style={[styles.otLabel, { color: theme.textMuted }]}>Days Present / Shift Standard</Text>
                <Text style={[styles.otVal, { color: theme.textPrimary }]}>{monthlyMetrics.presentCount} Days ({(monthlyMetrics.presentCount * 8).toFixed(1)} hrs)</Text>
              </View>
              <View style={styles.otRow}>
                <Text style={[styles.otLabel, { color: theme.textMuted }]}>Overtime / Excess Stay Hours</Text>
                <Text style={[styles.otVal, { color: theme.accent }]}>+{monthlyMetrics.totalOtHours.toFixed(1)} Hours</Text>
              </View>
              <View style={styles.otRow}>
                <Text style={[styles.otLabel, { color: theme.textMuted }]}>Overtime Hourly Rate (1.5x)</Text>
                <Text style={[styles.otVal, { color: theme.textPrimary }]}>₹{((currentUser?.basic || 45000) / 180 * 1.5).toFixed(2)} / hr</Text>
              </View>

              <View style={[styles.otDivider, { backgroundColor: theme.cardBorder }]} />

              <View style={styles.otTotalRow}>
                <View>
                  <Text style={[styles.otTotalLabel, { color: theme.textPrimary }]}>Total Overtime Bonus Pay</Text>
                  <Text style={[styles.otTotalSub, { color: theme.textMuted }]}>
                    Calculated for {monthNames[selectedMonth]} {selectedYear}
                  </Text>
                </View>
                <Text style={[styles.otTotalVal, { color: theme.primary }]}>
                  + ₹{otTotalBonusPay.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                </Text>
              </View>
            </View>
          </View>
        ) : activeTab === 'history' ? (
          <View>
            {/* Month Switcher */}
            <View style={[styles.walletMonthHeader, { backgroundColor: theme.card, borderColor: theme.cardBorder }]}>
              <TouchableOpacity style={styles.monthNavBtn} onPress={handlePrevMonth}><Icon name="chevron-left" size={16} color={theme.primary} /></TouchableOpacity>
              <TouchableOpacity style={[styles.todayChip, { backgroundColor: theme.inputBg }]} onPress={handleTodayMonth}><Text style={[styles.todayChipText, { color: theme.textPrimary }]}>Today</Text></TouchableOpacity>
              <Text style={[styles.walletMonthTitle, { color: theme.primary }]}>{monthNames[selectedMonth]} {selectedYear}</Text>
              <TouchableOpacity style={styles.monthNavBtn} onPress={onRefresh}><Icon name="sparkles" size={14} color={theme.primary} /></TouchableOpacity>
              <TouchableOpacity style={styles.monthNavBtn} onPress={handleNextMonth}><Icon name="chevron-right" size={16} color={theme.primary} /></TouchableOpacity>
            </View>

            {/* First IN / Last OUT Rule + Monthly Hours Summary */}
            <View style={[styles.calendarCard, { backgroundColor: theme.card, borderColor: theme.cardBorder, marginBottom: 12 }]}>
              <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 10 }}>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, flex: 1 }}>
                  <Icon name="history" size={16} color={theme.primary} />
                  <Text style={{ fontSize: 13, fontWeight: '800', color: theme.textPrimary }}>
                    Daily Punch & Work Hours History
                  </Text>
                </View>
                <View
                  style={{
                    paddingHorizontal: 8,
                    paddingVertical: 3,
                    borderRadius: 8,
                    backgroundColor: (companyConfig as any)?.firstInLastOutEnabled ? '#0d948818' : theme.inputBg,
                    borderWidth: 1,
                    borderColor: (companyConfig as any)?.firstInLastOutEnabled ? '#0d948845' : theme.cardBorder,
                  }}
                >
                  <Text style={{ fontSize: 10, fontWeight: '800', color: (companyConfig as any)?.firstInLastOutEnabled ? theme.primary : theme.textMuted }}>
                    {(companyConfig as any)?.firstInLastOutEnabled ? 'First IN / Last OUT' : 'Standard Mode'}
                  </Text>
                </View>
              </View>

              {(companyConfig as any)?.firstInLastOutEnabled && (
                <Text style={{ fontSize: 11, color: theme.textMuted, marginBottom: 10 }}>
                  When more than 2 punches are recorded in a day, only your First IN and Last OUT count toward total hours worked & payroll.
                </Text>
              )}

              <View style={{ flexDirection: 'row', gap: 8 }}>
                <View style={{ flex: 1, backgroundColor: theme.inputBg, borderRadius: 10, padding: 10 }}>
                  <Text style={{ fontSize: 10, fontWeight: '700', color: theme.textMuted }}>TOTAL WORKED</Text>
                  <Text style={{ fontSize: 15, fontWeight: '900', color: theme.textPrimary, marginTop: 2 }}>
                    {Math.floor(historyDayEntries.totalWorkedMins / 60)}h {historyDayEntries.totalWorkedMins % 60}m
                  </Text>
                </View>
                <View style={{ flex: 1, backgroundColor: theme.inputBg, borderRadius: 10, padding: 10 }}>
                  <Text style={{ fontSize: 10, fontWeight: '700', color: theme.textMuted }}>DAYS PUNCHED</Text>
                  <Text style={{ fontSize: 15, fontWeight: '900', color: theme.textPrimary, marginTop: 2 }}>
                    {historyDayEntries.all.length} Days
                  </Text>
                </View>
                <View style={{ flex: 1, backgroundColor: theme.inputBg, borderRadius: 10, padding: 10 }}>
                  <Text style={{ fontSize: 10, fontWeight: '700', color: theme.textMuted }}>PUNCH LOGS</Text>
                  <Text style={{ fontSize: 15, fontWeight: '900', color: theme.primary, marginTop: 2 }}>
                    {historyDayEntries.totalPunchCount} Punches
                  </Text>
                </View>
              </View>

              {/* Filter Chips */}
              <View style={{ flexDirection: 'row', gap: 6, marginTop: 10 }}>
                {[
                  { id: 'all' as const, label: `All (${historyDayEntries.all.length})` },
                  { id: 'multi' as const, label: 'Multi-Punch (>2)' },
                  { id: 'ot' as const, label: 'With OT' },
                ].map((chip) => {
                  const active = historyFilter === chip.id;
                  return (
                    <TouchableOpacity
                      key={chip.id}
                      onPress={() => setHistoryFilter(chip.id)}
                      style={{
                        paddingHorizontal: 10,
                        paddingVertical: 5,
                        borderRadius: 14,
                        backgroundColor: active ? theme.primary : theme.inputBg,
                      }}
                    >
                      <Text style={{ fontSize: 11, fontWeight: '700', color: active ? '#ffffff' : theme.textMuted }}>
                        {chip.label}
                      </Text>
                    </TouchableOpacity>
                  );
                })}
              </View>
            </View>

            {/* Day-by-Day Punch History List */}
            {historyDayEntries.filtered.length === 0 ? (
              <View style={[styles.calendarCard, { backgroundColor: theme.card, borderColor: theme.cardBorder, alignItems: 'center', paddingVertical: 28 }]}>
                <Icon name="clock" size={28} color={theme.textMuted} />
                <Text style={{ fontSize: 13, fontWeight: '700', color: theme.textPrimary, marginTop: 8 }}>
                  No Punch History Found
                </Text>
                <Text style={{ fontSize: 11, color: theme.textMuted, marginTop: 3, textAlign: 'center' }}>
                  No recorded punches match this filter in {monthNames[selectedMonth]} {selectedYear}.
                </Text>
              </View>
            ) : (
              historyDayEntries.filtered.map((item) => {
                const isFilo = Boolean((companyConfig as any)?.firstInLastOutEnabled);
                const punches = item.allPunches || [];
                const displayWorkedMins = item.effectiveMins > 0 ? item.effectiveMins : item.liveElapsedMins;
                const workedHrs = Math.floor(displayWorkedMins / 60);
                const workedRemMins = displayWorkedMins % 60;
                const workedDisplay =
                  displayWorkedMins > 0
                    ? `${workedHrs}h ${workedRemMins}m${item.effectiveMins === 0 && item.liveElapsedMins > 0 ? ' (Live)' : ''}`
                    : '0h 0m';
                const dateLabel = new Date(item.dateStr + 'T12:00:00Z').toLocaleDateString('en-US', {
                  weekday: 'short',
                  month: 'short',
                  day: 'numeric',
                });
                const statusBadgeText =
                  item.effectiveMins === 0 && item.liveElapsedMins > 0
                    ? 'Working'
                    : item.primaryStatus === 'present'
                    ? 'Present'
                    : item.primaryStatus === 'absent_late' || item.primaryStatus === 'absent_early'
                    ? 'Half-Day'
                    : item.primaryStatus === 'absent_both' || item.primaryStatus === 'absent_unmarked'
                    ? 'Absent'
                    : 'Recorded';
                const statusColor =
                  statusBadgeText === 'Present' || statusBadgeText === 'Working'
                    ? '#16a34a'
                    : statusBadgeText === 'Half-Day'
                    ? '#ea580c'
                    : statusBadgeText === 'Absent'
                    ? '#ef4444'
                    : theme.textMuted;

                return (
                  <TouchableOpacity
                    key={item.dateStr}
                    activeOpacity={0.85}
                    onPress={() => setSelectedDayDetails(item)}
                    style={[
                      styles.calendarCard,
                      { backgroundColor: theme.card, borderColor: theme.cardBorder, marginBottom: 12, padding: 14 },
                    ]}
                  >
                    {/* Header Row */}
                    <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 10 }}>
                      <View>
                        <Text style={{ fontSize: 14, fontWeight: '800', color: theme.textPrimary }}>{dateLabel}</Text>
                        <Text style={{ fontSize: 11, color: theme.textMuted }}>
                          {item.shiftName} ({item.shiftStart} - {item.shiftEnd})
                        </Text>
                      </View>
                      <View style={{ alignItems: 'flex-end', gap: 4 }}>
                        <View style={{ paddingHorizontal: 8, paddingVertical: 3, borderRadius: 8, backgroundColor: `${statusColor}18` }}>
                          <Text style={{ fontSize: 10, fontWeight: '800', color: statusColor }}>{statusBadgeText}</Text>
                        </View>
                        <Text style={{ fontSize: 10, fontWeight: '700', color: theme.textMuted }}>
                          {punches.length} {punches.length === 1 ? 'Punch' : 'Punches'}
                        </Text>
                      </View>
                    </View>

                    {/* Effective First IN / Last OUT / Worked Summary */}
                    <View style={{ flexDirection: 'row', gap: 8, backgroundColor: theme.inputBg, borderRadius: 10, padding: 10, marginBottom: 10 }}>
                      <View style={{ flex: 1 }}>
                        <Text style={{ fontSize: 9.5, fontWeight: '700', color: theme.textMuted }}>
                          {isFilo ? 'FIRST IN' : 'CHECK-IN'}
                        </Text>
                        <Text style={{ fontSize: 12.5, fontWeight: '800', color: '#16a34a', marginTop: 2 }}>
                          {item.effectiveIn ? format12Hour(item.effectiveIn) : '--'}
                        </Text>
                      </View>
                      <View style={{ flex: 1 }}>
                        <Text style={{ fontSize: 9.5, fontWeight: '700', color: theme.textMuted }}>
                          {isFilo ? 'LAST OUT' : 'CHECK-OUT'}
                        </Text>
                        <Text style={{ fontSize: 12.5, fontWeight: '800', color: '#0284c7', marginTop: 2 }}>
                          {item.effectiveOut
                            ? format12Hour(item.effectiveOut)
                            : item.liveElapsedMins > 0
                            ? 'Active'
                            : '--'}
                        </Text>
                      </View>
                      <View style={{ flex: 1, alignItems: 'flex-end' }}>
                        <Text style={{ fontSize: 9.5, fontWeight: '700', color: theme.textMuted }}>HOURS WORKED</Text>
                        <Text style={{ fontSize: 12.5, fontWeight: '900', color: theme.textPrimary, marginTop: 2 }}>
                          {workedDisplay}
                        </Text>
                        {item.excessStayStr && (
                          <Text style={{ fontSize: 9.5, fontWeight: '800', color: theme.primary }}>
                            OT: {item.excessStayStr}
                          </Text>
                        )}
                      </View>
                    </View>

                    {/* Individual Punches List */}
                    {punches.length > 0 && (
                      <View style={{ borderTopWidth: 1, borderTopColor: theme.cardBorder, paddingTop: 8, gap: 6 }}>
                        {punches.map((pTime: string, idx: number) => {
                          const isFirst = idx === 0;
                          const isLast = idx === punches.length - 1 && punches.length >= 2;
                          const isIgnored = isFilo && !isFirst && !isLast;
                          const prevMins = idx > 0 ? parseTimeToMinutes(punches[idx - 1]) : -1;
                          const curMins = parseTimeToMinutes(pTime);
                          const diffMins =
                            prevMins >= 0 && curMins >= 0
                              ? curMins >= prevMins
                                ? curMins - prevMins
                                : curMins + 1440 - prevMins
                              : 0;
                          const tagText = isFirst
                            ? isFilo
                              ? 'FIRST IN · COUNTED'
                              : 'CHECK-IN'
                            : isLast
                            ? isFilo
                              ? 'LAST OUT · COUNTED'
                              : 'CHECK-OUT'
                            : isIgnored
                            ? 'INTERMEDIATE · IGNORED'
                            : `PUNCH #${idx + 1}`;
                          const tagColor = isFirst
                            ? '#16a34a'
                            : isLast
                            ? '#0284c7'
                            : isIgnored
                            ? '#d97706'
                            : theme.textMuted;

                          return (
                            <View
                              key={`${item.dateStr}-p-${idx}`}
                              style={{
                                flexDirection: 'row',
                                alignItems: 'center',
                                justifyContent: 'space-between',
                                paddingVertical: 3,
                                opacity: isIgnored ? 0.65 : 1,
                              }}
                            >
                              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                                <Text style={{ fontSize: 10.5, fontWeight: '800', color: theme.textMuted, width: 22 }}>
                                  #{idx + 1}
                                </Text>
                                <Text
                                  style={{
                                    fontSize: 12.5,
                                    fontWeight: '800',
                                    color: theme.textPrimary,
                                    textDecorationLine: isIgnored ? 'line-through' : 'none',
                                  }}
                                >
                                  {format12Hour(pTime)}
                                </Text>
                                {idx > 0 && diffMins > 0 && (
                                  <Text style={{ fontSize: 10, color: theme.textMuted }}>
                                    (+{Math.floor(diffMins / 60)}h {diffMins % 60}m)
                                  </Text>
                                )}
                              </View>
                              <View style={{ paddingHorizontal: 7, paddingVertical: 2, borderRadius: 6, backgroundColor: `${tagColor}18` }}>
                                <Text style={{ fontSize: 9.5, fontWeight: '800', color: tagColor }}>{tagText}</Text>
                              </View>
                            </View>
                          );
                        })}
                      </View>
                    )}
                  </TouchableOpacity>
                );
              })
            )}
          </View>
        ) : null}
      </ScrollView>

      {/* DAY INSPECTION MODAL */}
      <Modal visible={Boolean(selectedDayDetails)} animationType="fade" transparent>
        <View style={styles.modalOverlay}>
          <View style={[styles.modalContent, { backgroundColor: theme.card, borderColor: theme.cardBorder }]}>
            <View style={styles.modalHeader}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                <Icon name="calendar" size={18} color={theme.primary} />
                <Text style={[styles.modalTitle, { color: theme.textPrimary }]}>
                  Day Details: {selectedDayDetails?.dateStr}
                </Text>
              </View>
              <TouchableOpacity onPress={() => setSelectedDayDetails(null)}>
                <Icon name="cross" size={18} color={theme.textMuted} />
              </TouchableOpacity>
            </View>

            <View style={{ marginTop: 10, gap: 8 }}>
              {/* Primary Status Banner */}
              <View
                style={{
                  padding: 10,
                  borderRadius: 10,
                  backgroundColor:
                    selectedDayDetails?.primaryStatus === 'present'
                      ? '#dcfce7'
                      : selectedDayDetails?.primaryStatus === 'absent_both' || selectedDayDetails?.primaryStatus === 'absent_unmarked'
                      ? '#fee2e2'
                      : selectedDayDetails?.primaryStatus === 'absent_late' || selectedDayDetails?.primaryStatus === 'absent_early'
                      ? '#ffedd5'
                      : theme.inputBg,
                  borderWidth: 1,
                  borderColor:
                    selectedDayDetails?.primaryStatus === 'present'
                      ? '#86efac'
                      : selectedDayDetails?.primaryStatus === 'absent_both' || selectedDayDetails?.primaryStatus === 'absent_unmarked'
                      ? '#fca5a5'
                      : selectedDayDetails?.primaryStatus === 'absent_late' || selectedDayDetails?.primaryStatus === 'absent_early'
                      ? '#fdba74'
                      : theme.cardBorder,
                }}
              >
                <Text
                  style={{
                    fontSize: 13,
                    fontWeight: '900',
                    color:
                      selectedDayDetails?.primaryStatus === 'present'
                        ? '#15803d'
                        : selectedDayDetails?.primaryStatus === 'absent_both' || selectedDayDetails?.primaryStatus === 'absent_unmarked'
                        ? '#b91c1c'
                        : selectedDayDetails?.primaryStatus === 'absent_late' || selectedDayDetails?.primaryStatus === 'absent_early'
                        ? '#c2410c'
                        : theme.textPrimary,
                  }}
                >
                  {selectedDayDetails?.primaryStatus === 'present'
                    ? '🟢 Present'
                    : selectedDayDetails?.primaryStatus === 'absent_both'
                    ? '🔴 Absent (Late Check-in & Early Checkout)'
                    : selectedDayDetails?.primaryStatus === 'absent_late'
                    ? '🟠 Half-Day (Checked in after Grace Period)'
                    : selectedDayDetails?.primaryStatus === 'absent_early'
                    ? '🟠 Half-Day (Checked out before Shift End)'
                    : selectedDayDetails?.primaryStatus === 'absent_unmarked'
                    ? '🔴 Absent (No Punch Recorded)'
                    : selectedDayDetails?.primaryStatus === 'weekoff'
                    ? '🏖️ Weekly Off'
                    : selectedDayDetails?.primaryStatus === 'holiday'
                    ? '🎉 Company Holiday'
                    : 'Attendance Record'}
                </Text>
              </View>

              <View style={styles.modalDetailRow}>
                <Text style={[styles.modalDetailLabel, { color: theme.textMuted }]}>Shift:</Text>
                <Text style={[styles.modalDetailValue, { color: theme.textPrimary }]}>
                  {selectedDayDetails?.shiftName} ({selectedDayDetails?.shiftStart} - {selectedDayDetails?.shiftEnd})
                </Text>
              </View>

              <View style={styles.modalDetailRow}>
                <Text style={[styles.modalDetailLabel, { color: theme.textMuted }]}>Grace Setting:</Text>
                <Text style={[styles.modalDetailValue, { color: theme.textPrimary }]}>
                  {selectedDayDetails?.morningGraceMins} mins morning grace
                </Text>
              </View>

              <View style={styles.modalDetailRow}>
                <Text style={[styles.modalDetailLabel, { color: theme.textMuted }]}>Punch Timings:</Text>
                <Text style={[styles.modalDetailValue, { color: theme.textPrimary }]}>{selectedDayDetails?.timingsStr}</Text>
              </View>

              {selectedDayDetails?.effectiveHoursStr && (
                <View style={styles.modalDetailRow}>
                  <Text style={[styles.modalDetailLabel, { color: theme.textMuted }]}>Effective Work Time:</Text>
                  <Text style={[styles.modalDetailValue, { color: '#16a34a', fontWeight: '800' }]}>{selectedDayDetails?.effectiveHoursStr}</Text>
                </View>
              )}

              {Array.isArray(selectedDayDetails?.allPunches) && selectedDayDetails.allPunches.length > 0 && (
                <View style={{ marginTop: 4, paddingTop: 6, borderTopWidth: 1, borderTopColor: theme.cardBorder }}>
                  <Text style={{ fontSize: 11, fontWeight: '800', color: theme.textPrimary, marginBottom: 4 }}>
                    Day Punch Logs ({selectedDayDetails.allPunches.length})
                    {Boolean((companyConfig as any)?.firstInLastOutEnabled) && selectedDayDetails.allPunches.length > 2
                      ? ' · First IN / Last OUT'
                      : ''}
                  </Text>
                  {selectedDayDetails.allPunches.map((pTime: string, idx: number) => {
                    const isFirst = idx === 0;
                    const isLast = idx === selectedDayDetails.allPunches.length - 1 && selectedDayDetails.allPunches.length >= 2;
                    const isIgnored = Boolean((companyConfig as any)?.firstInLastOutEnabled) && !isFirst && !isLast;
                    return (
                      <View key={`modal-p-${idx}`} style={{ flexDirection: 'row', justifyContent: 'space-between', paddingVertical: 2 }}>
                        <Text style={{ fontSize: 11.5, fontWeight: '700', color: isIgnored ? theme.textMuted : theme.textPrimary }}>
                          #{idx + 1} · {format12Hour(pTime)}
                        </Text>
                        <Text style={{ fontSize: 10, fontWeight: '800', color: isFirst ? '#16a34a' : isLast ? '#0284c7' : '#d97706' }}>
                          {isFirst ? 'FIRST IN' : isLast ? 'LAST OUT' : isIgnored ? 'IGNORED (FILO)' : 'PUNCH'}
                        </Text>
                      </View>
                    );
                  })}
                </View>
              )}

              {selectedDayDetails?.lateComingStr && (
                <View style={styles.modalDetailRow}>
                  <Text style={[styles.modalDetailLabel, { color: theme.textMuted }]}>Late Check-in:</Text>
                  <Text style={[styles.modalDetailValue, { color: '#ea580c', fontWeight: '800' }]}>
                    ⚠️ Late by {selectedDayDetails?.lateComingStr} (Grace Exceeded){'\n'}→ Marked as Half-Day
                  </Text>
                </View>
              )}

              {selectedDayDetails?.earlyOutStr && (
                <View style={styles.modalDetailRow}>
                  <Text style={[styles.modalDetailLabel, { color: theme.textMuted }]}>Early Checkout:</Text>
                  <Text style={[styles.modalDetailValue, { color: '#ea580c', fontWeight: '800' }]}>
                    ⚠️ Checked out {selectedDayDetails?.earlyOutStr} early{'\n'}→ Marked as Half-Day
                  </Text>
                </View>
              )}

              {selectedDayDetails?.earlyComingStr && !selectedDayDetails?.lateComingStr && (
                <View style={styles.modalDetailRow}>
                  <Text style={[styles.modalDetailLabel, { color: theme.textMuted }]}>Early Arrival:</Text>
                  <Text style={[styles.modalDetailValue, { color: theme.primary, fontWeight: '800' }]}>{selectedDayDetails?.earlyComingStr}</Text>
                </View>
              )}

              {selectedDayDetails?.excessStayStr && (
                <View style={styles.modalDetailRow}>
                  <Text style={[styles.modalDetailLabel, { color: theme.textMuted }]}>Excess Stay / OT:</Text>
                  <Text style={[styles.modalDetailValue, { color: theme.primary, fontWeight: '800' }]}>{selectedDayDetails?.excessStayStr}</Text>
                </View>
              )}

              {selectedDayDetails?.shortfallStr && (
                <View style={styles.modalDetailRow}>
                  <Text style={[styles.modalDetailLabel, { color: theme.textMuted }]}>Shortfall:</Text>
                  <Text style={[styles.modalDetailValue, { color: '#ef4444', fontWeight: '800' }]}>{selectedDayDetails?.shortfallStr}</Text>
                </View>
              )}

              <View style={styles.modalDetailRow}>
                <Text style={[styles.modalDetailLabel, { color: theme.textMuted }]}>Verification Status:</Text>
                <Text style={[styles.modalDetailValue, { color: selectedDayDetails?.hasValidation ? '#16a34a' : theme.textMuted }]}>
                  {selectedDayDetails?.hasValidation ? '✅ Biometric & Geofence Validated' : 'None / Not Punched'}
                </Text>
              </View>
            </View>

            {['absent_unmarked', 'absent_late', 'absent_early', 'absent_both'].includes(selectedDayDetails?.primaryStatus) && (
              <TouchableOpacity
                style={[styles.modalScanBtn, { backgroundColor: '#059669', marginTop: 14 }]}
                onPress={() => {
                  const targetDate = selectedDayDetails.dateStr;
                  const existingIn = selectedDayDetails.existingRec?.checkIn || selectedDayDetails.existingRec?.clockIn || selectedDayDetails.shiftStart || '09:00';
                  const existingOut = selectedDayDetails.existingRec?.checkOut || selectedDayDetails.existingRec?.clockOut || selectedDayDetails.shiftEnd || '18:00';
                  setApplyForm((prev) => ({
                    ...prev,
                    regDate: targetDate,
                    regCheckIn: existingIn,
                    regCheckOut: existingOut,
                    regType: 'Missing Punch Correction',
                    reason: '',
                  }));
                  setSelectedDayDetails(null);
                  setApplyModalType('regularization');
                }}
              >
                <Text style={styles.modalScanBtnText}>Apply Attendance Regularization</Text>
              </TouchableOpacity>
            )}

            <TouchableOpacity
              style={[styles.modalScanBtn, { backgroundColor: theme.primary, marginTop: 10 }]}
              onPress={() => setSelectedDayDetails(null)}
            >
              <Text style={styles.modalScanBtnText}>Close</Text>
            </TouchableOpacity>
          </View>
        </View>
      </Modal>

      {/* QUICK APPLY MODAL (Leave / Permission) */}
      <Modal visible={Boolean(applyModalType)} animationType="slide" transparent>
        <View style={styles.modalOverlay}>
          <View style={[styles.modalContent, { backgroundColor: theme.card, borderColor: theme.cardBorder, maxHeight: '85%' }]}>
            <View style={styles.modalHeader}>
              <Text style={[styles.modalTitle, { color: theme.textPrimary }]}>
                {applyModalType === 'leave'
                  ? 'Apply Leave'
                  : applyModalType === 'regularization'
                  ? 'Attendance Regularization'
                  : 'Apply Permission'}
              </Text>
              <TouchableOpacity onPress={() => setApplyModalType(null)}>
                <Icon name="cross" size={18} color={theme.textMuted} />
              </TouchableOpacity>
            </View>

            <ScrollView contentContainerStyle={{ gap: 12, marginTop: 10 }}>
              {applyModalType === 'leave' && (
                <>
                  <Text style={[styles.formLabel, { color: theme.textPrimary }]}>Leave Category</Text>
                  <View style={styles.categoryPillsRow}>
                    {configuredLeaveTypes.map((lt: any, ltIdx: number) => (
                      <TouchableOpacity
                        key={`cat-${lt.id || lt.name || 'cat'}-${ltIdx}`}
                        style={[
                          styles.catPill,
                          { backgroundColor: theme.inputBg },
                          applyForm.category === lt.name && { backgroundColor: theme.primary },
                        ]}
                        onPress={() => setApplyForm({ ...applyForm, category: lt.name })}
                      >
                        <Text style={[styles.catPillText, { color: applyForm.category === lt.name ? '#ffffff' : theme.textPrimary }]}>
                          {lt.name}
                        </Text>
                      </TouchableOpacity>
                    ))}
                  </View>

                  <Text style={[styles.formLabel, { color: theme.textPrimary }]}>Start Date (YYYY-MM-DD)</Text>
                  <TextInput
                    style={[styles.formInput, { backgroundColor: theme.inputBg, color: theme.textPrimary, borderColor: theme.cardBorder }]}
                    value={applyForm.startDate}
                    onChangeText={(t) => setApplyForm({ ...applyForm, startDate: t })}
                    placeholder="YYYY-MM-DD"
                    placeholderTextColor={theme.textMuted}
                  />

                  <Text style={[styles.formLabel, { color: theme.textPrimary }]}>End Date (YYYY-MM-DD)</Text>
                  <TextInput
                    style={[styles.formInput, { backgroundColor: theme.inputBg, color: theme.textPrimary, borderColor: theme.cardBorder }]}
                    value={applyForm.endDate}
                    onChangeText={(t) => setApplyForm({ ...applyForm, endDate: t })}
                    placeholder="YYYY-MM-DD"
                    placeholderTextColor={theme.textMuted}
                  />

                  <Text style={[styles.formLabel, { color: theme.textPrimary }]}>Days</Text>
                  <TextInput
                    style={[styles.formInput, { backgroundColor: theme.inputBg, color: theme.textPrimary, borderColor: theme.cardBorder }]}
                    value={applyForm.days}
                    onChangeText={(t) => setApplyForm({ ...applyForm, days: t })}
                    keyboardType="numeric"
                  />
                </>
              )}

              {applyModalType === 'permission' && (
                <>
                  <Text style={[styles.formLabel, { color: theme.textPrimary }]}>Permission Date (YYYY-MM-DD)</Text>
                  <TextInput
                    style={[styles.formInput, { backgroundColor: theme.inputBg, color: theme.textPrimary, borderColor: theme.cardBorder }]}
                    value={applyForm.permDate}
                    onChangeText={(t) => setApplyForm({ ...applyForm, permDate: t })}
                    placeholder="YYYY-MM-DD"
                    placeholderTextColor={theme.textMuted}
                  />

                  <Text style={[styles.formLabel, { color: theme.textPrimary }]}>Duration (Hours)</Text>
                  <View style={styles.categoryPillsRow}>
                    {['1', '1.5', '2'].map((hr) => (
                      <TouchableOpacity
                        key={hr}
                        style={[
                          styles.catPill,
                          { backgroundColor: theme.inputBg },
                          applyForm.permHours === hr && { backgroundColor: theme.primary },
                        ]}
                        onPress={() => setApplyForm({ ...applyForm, permHours: hr })}
                      >
                        <Text style={[styles.catPillText, { color: applyForm.permHours === hr ? '#ffffff' : theme.textPrimary }]}>
                          {hr} Hr
                        </Text>
                      </TouchableOpacity>
                    ))}
                  </View>
                </>
              )}

              {applyModalType === 'regularization' && (
                <>
                  <Text style={[styles.formLabel, { color: theme.textPrimary }]}>Correction Type</Text>
                  <View style={styles.categoryPillsRow}>
                    {['Missing Punch Correction', 'Absent to Present', 'Biometric / Shift Issue'].map((rt) => (
                      <TouchableOpacity
                        key={rt}
                        style={[
                          styles.catPill,
                          { backgroundColor: theme.inputBg },
                          applyForm.regType === rt && { backgroundColor: '#059669' },
                        ]}
                        onPress={() => setApplyForm({ ...applyForm, regType: rt })}
                      >
                        <Text style={[styles.catPillText, { color: applyForm.regType === rt ? '#ffffff' : theme.textPrimary }]}>
                          {rt}
                        </Text>
                      </TouchableOpacity>
                    ))}
                  </View>

                  <Text style={[styles.formLabel, { color: theme.textPrimary }]}>Attendance Date (YYYY-MM-DD)</Text>
                  <TextInput
                    style={[styles.formInput, { backgroundColor: theme.inputBg, color: theme.textPrimary, borderColor: theme.cardBorder }]}
                    value={applyForm.regDate}
                    onChangeText={(t) => setApplyForm({ ...applyForm, regDate: t })}
                    placeholder="YYYY-MM-DD"
                    placeholderTextColor={theme.textMuted}
                  />

                  <View style={{ flexDirection: 'row', gap: 10 }}>
                    <View style={{ flex: 1 }}>
                      <Text style={[styles.formLabel, { color: theme.textPrimary }]}>Check-In Time</Text>
                      <TextInput
                        style={[styles.formInput, { backgroundColor: theme.inputBg, color: theme.textPrimary, borderColor: theme.cardBorder }]}
                        value={applyForm.regCheckIn}
                        onChangeText={(t) => setApplyForm({ ...applyForm, regCheckIn: t })}
                        placeholder="09:00"
                        placeholderTextColor={theme.textMuted}
                      />
                    </View>
                    <View style={{ flex: 1 }}>
                      <Text style={[styles.formLabel, { color: theme.textPrimary }]}>Check-Out Time</Text>
                      <TextInput
                        style={[styles.formInput, { backgroundColor: theme.inputBg, color: theme.textPrimary, borderColor: theme.cardBorder }]}
                        value={applyForm.regCheckOut}
                        onChangeText={(t) => setApplyForm({ ...applyForm, regCheckOut: t })}
                        placeholder="18:00"
                        placeholderTextColor={theme.textMuted}
                      />
                    </View>
                  </View>

                  <Text style={{ fontSize: 11, color: '#059669', fontWeight: '600' }}>
                    Note: Attendance marks Present only after approval. If rejected, it remains Absent.
                  </Text>
                </>
              )}

              <Text style={[styles.formLabel, { color: theme.textPrimary }]}>Reason / Remarks</Text>
              <TextInput
                style={[styles.formInput, { backgroundColor: theme.inputBg, color: theme.textPrimary, borderColor: theme.cardBorder, height: 60 }]}
                value={applyForm.reason}
                onChangeText={(t) => setApplyForm({ ...applyForm, reason: t })}
                placeholder="Reason for application"
                placeholderTextColor={theme.textMuted}
                multiline
              />

              <TouchableOpacity
                style={[styles.modalScanBtn, { backgroundColor: theme.primary, marginTop: 10 }]}
                onPress={handleQuickApplySubmit}
                disabled={applyLoading}
              >
                {applyLoading ? (
                  <ActivityIndicator size="small" color="#ffffff" />
                ) : (
                  <Text style={styles.modalScanBtnText}>Submit Application</Text>
                )}
              </TouchableOpacity>
            </ScrollView>
          </View>
        </View>
      </Modal>

      {/* BIOMETRIC FACE SCANNER MODAL */}
      <Modal visible={scannerModalVisible} animationType="slide" transparent>
        <View style={styles.modalOverlay}>
          <View style={[styles.modalContent, { backgroundColor: theme.card, borderColor: theme.cardBorder }]}>
            <View style={styles.modalHeader}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                <Icon name="camera" size={20} color={theme.primary} />
                <Text style={[styles.modalTitle, { color: theme.textPrimary }]}>Biometric Face Scan</Text>
              </View>
              <TouchableOpacity onPress={() => setScannerModalVisible(false)}>
                <Icon name="cross" size={18} color={theme.textMuted} />
              </TouchableOpacity>
            </View>

            <Text style={[styles.modalSub, { color: theme.textMuted }]}>
              Emp ID: <Text style={{ fontWeight: '800', color: theme.primary }}>{currentUser?.empCode || 'SW001'}</Text> • {currentUser?.name || 'Employee'}
            </Text>

            <View style={[styles.modalCameraBox, { backgroundColor: theme.inputBg, borderColor: theme.cardBorder }]}>
              {capturedImageUri ? (
                <Image source={{ uri: capturedImageUri }} style={styles.previewImage} resizeMode="cover" />
              ) : (
                <View style={[styles.modalFaceOval, { borderColor: scanningStatus === 'failed' ? theme.danger : theme.success }]}>
                  <Icon name="camera" size={46} color={scanningStatus === 'verifying' ? theme.accent : scanningStatus === 'failed' ? theme.danger : theme.success} />
                </View>
              )}
              {scanningStatus === 'verifying' && <View style={[styles.laserBeam, { backgroundColor: theme.accent }]} />}
            </View>

            {scanningStatus === 'ready' && (
              <Text style={[styles.statusMsg, { color: theme.textMuted }]}>
                Align face inside the frame and tap 'Start Facial Recognition'
              </Text>
            )}

            {(scanningStatus === 'capturing' || scanningStatus === 'verifying') && (
              <View style={styles.loadingRow}>
                <ActivityIndicator size="small" color={theme.primary} />
                <Text style={[styles.statusMsg, { color: theme.primary }]}>
                  {scanningStatus === 'capturing' ? 'Capturing Biometric Frame...' : 'Verifying ...'}
                </Text>
              </View>
            )}

            {scanningStatus === 'success' && (
              <View style={[styles.resBox, { backgroundColor: theme.successSoft, borderColor: theme.success }]}>
                <Text style={[styles.resTitle, { color: theme.success }]}>
                  ✅ Face Match Authenticated ({(matchScore || 99.4).toFixed(1)}%)
                </Text>
                <Text style={[styles.resText, { color: theme.textPrimary }]}>{resultMsg}</Text>
              </View>
            )}

            {scanningStatus === 'failed' && (
              <View style={[styles.resBox, { backgroundColor: theme.dangerSoft, borderColor: theme.danger }]}>
                <Text style={[styles.resTitle, { color: theme.danger }]}>
                  {lastErrorType === 'LOCATION_ERROR'
                    ? '📍 Location / Geofence Failed'
                    : lastErrorType === 'FACE_MISMATCH_ERROR'
                    ? '❌ Face Not Matched, Try Again'
                    : '❌ Verification Failed'}
                </Text>
                <Text style={[styles.resText, { color: theme.danger }]}>{resultMsg}</Text>

                {/* Fallback button rendered strictly when location fails 2+ consecutive times */}
                {lastErrorType === 'LOCATION_ERROR' && locationFailureCount >= 2 && (
                  <TouchableOpacity
                    style={[styles.wifiFallbackBtn, { backgroundColor: theme.primary }]}
                    onPress={handleVerifyViaOfficeWifi}
                    disabled={isVerifyingWifi}
                  >
                    {isVerifyingWifi ? (
                      <ActivityIndicator size="small" color="#ffffff" />
                    ) : (
                      <>
                        <Icon name="wifi" size={16} color="#ffffff" />
                        <Text style={styles.wifiFallbackBtnText}>Verify via Office Wi-Fi</Text>
                      </>
                    )}
                  </TouchableOpacity>
                )}
              </View>
            )}

            {scanningStatus === 'ready' && (
              <TouchableOpacity style={[styles.modalScanBtn, { backgroundColor: theme.primary }]} onPress={() => handleStartBiometricVerification(isLocationVerifiedViaWifi)}>
                <Text style={styles.modalScanBtnText}>Start Facial Recognition Check</Text>
              </TouchableOpacity>
            )}

            {/* Retry options depending on error classification */}
            {scanningStatus === 'failed' && lastErrorType === 'FACE_MISMATCH_ERROR' && (
              <TouchableOpacity
                style={[styles.modalScanBtn, { backgroundColor: theme.primary, marginTop: 8 }]}
                onPress={() => {
                  setScanningStatus('ready');
                  setCapturedImageUri(null);
                  setResultMsg('');
                  handleStartBiometricVerification(isLocationVerifiedViaWifi);
                }}
              >
                <Text style={styles.modalScanBtnText}>Retry Face Scan</Text>
              </TouchableOpacity>
            )}

            {scanningStatus === 'failed' && lastErrorType === 'LOCATION_ERROR' && locationFailureCount < 2 && (
              <TouchableOpacity
                style={[styles.modalScanBtn, { backgroundColor: theme.primary, marginTop: 8 }]}
                onPress={() => {
                  setScanningStatus('ready');
                  setCapturedImageUri(null);
                  setResultMsg('');
                  handleStartBiometricVerification(false);
                }}
              >
                <Text style={styles.modalScanBtnText}>Retry Location & Face Check</Text>
              </TouchableOpacity>
            )}

            {(scanningStatus === 'success' || scanningStatus === 'failed') && (
              <TouchableOpacity
                style={[styles.modalScanBtn, { backgroundColor: scanningStatus === 'success' ? theme.primary : theme.danger, marginTop: 8 }]}
                onPress={() => setScannerModalVisible(false)}
              >
                <Text style={styles.modalScanBtnText}>{scanningStatus === 'success' ? 'Done' : 'Close'}</Text>
              </TouchableOpacity>
            )}
          </View>
        </View>
      </Modal>

      {/* Face Biometric Enrollment Modal */}
      <FaceRegistrationModal
        visible={faceModalVisible}
        onClose={() => setFaceModalVisible(false)}
        theme={theme}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  tabToggleRow: {
    flexDirection: 'row',
    marginHorizontal: 16,
    marginTop: 14,
    borderRadius: 14,
    padding: 4,
  },
  subTab: {
    flex: 1,
    paddingVertical: 10,
    alignItems: 'center',
    borderRadius: 10,
  },
  subTabText: {
    fontSize: 12,
    fontWeight: '700',
  },
  content: {
    padding: 16,
    paddingBottom: 110,
  },

  clockCard: {
    borderRadius: 18,
    padding: 20,
    alignItems: 'center',
    marginBottom: 16,
    borderWidth: 1,
  },
  clockTime: {
    fontSize: 34,
    fontWeight: '900',
    letterSpacing: 1,
  },
  clockDate: {
    fontSize: 13,
    marginTop: 4,
    marginBottom: 12,
  },
  geofenceChip: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 20,
    gap: 6,
  },
  geofenceText: {
    fontSize: 11,
    fontWeight: '700',
  },
  scannerCard: {
    borderRadius: 18,
    padding: 16,
    alignItems: 'center',
    marginBottom: 20,
    borderWidth: 1,
  },
  shiftInfoCard: {
    width: '100%',
    borderRadius: 14,
    borderWidth: 1,
    padding: 12,
    marginBottom: 14,
  },
  shiftIconBox: {
    width: 36,
    height: 36,
    borderRadius: 18,
    alignItems: 'center',
    justifyContent: 'center',
  },
  shiftCardTitle: {
    fontSize: 14,
    fontWeight: '700',
  },
  shiftCardTimings: {
    fontSize: 12,
    fontWeight: '500',
    marginTop: 2,
  },
  rosterBadge: {
    backgroundColor: '#0284c720',
    paddingHorizontal: 6,
    paddingVertical: 1.5,
    borderRadius: 4,
    borderWidth: 0.5,
    borderColor: '#0284c750',
  },
  rosterBadgeText: {
    fontSize: 9,
    fontWeight: '800',
    color: '#0284c7',
  },
  shiftGraceBadge: {
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 8,
  },
  shiftGraceText: {
    fontSize: 11,
    fontWeight: '600',
  },
  cameraBox: {
    width: '100%',
    height: 180,
    borderRadius: 14,
    borderWidth: 2,
    borderStyle: 'dashed',
    justifyContent: 'center',
    alignItems: 'center',
    marginBottom: 16,
  },
  faceGuide: {
    alignItems: 'center',
  },
  faceOvalFrame: {
    width: 64,
    height: 64,
    borderRadius: 32,
    borderWidth: 2,
    justifyContent: 'center',
    alignItems: 'center',
    marginBottom: 8,
  },
  empTagText: {
    fontSize: 13,
    fontWeight: '800',
  },
  scannerStatusText: {
    fontSize: 11,
    marginTop: 4,
    textAlign: 'center',
  },
  actionBtn: {
    width: '100%',
    flexDirection: 'row',
    justifyContent: 'center',
    alignItems: 'center',
    gap: 8,
    paddingVertical: 14,
    borderRadius: 14,
    ...SHADOWS.sm,
  },
  actionBtnText: {
    color: '#ffffff',
    fontSize: 14,
    fontWeight: '800',
  },
  sectionHeader: {
    fontSize: 16,
    fontWeight: '800',
    marginBottom: 12,
    marginTop: 8,
  },
  timelineCard: {
    borderRadius: 16,
    padding: 16,
    borderWidth: 1,
  },
  timelineItem: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  dot: {
    width: 12,
    height: 12,
    borderRadius: 6,
  },
  timelineContent: {
    flex: 1,
  },
  timeLabel: {
    fontSize: 11,
  },
  timeVal: {
    fontSize: 15,
    fontWeight: '800',
    marginVertical: 2,
  },
  timeMeta: {
    fontSize: 10,
  },
  timelineDivider: {
    height: 20,
    width: 2,
    marginLeft: 5,
    marginVertical: 6,
  },
  monthHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    padding: 12,
    borderRadius: 14,
    marginBottom: 12,
    borderWidth: 1,
  },
  monthNavBtn: {
    padding: 8,
  },
  monthTitle: {
    fontSize: 16,
    fontWeight: '800',
  },
  applyHeaderCard: {
    borderRadius: 16,
    padding: 12,
    marginBottom: 12,
    borderWidth: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  applyCardTitle: {
    fontSize: 14,
    fontWeight: '800',
  },
  applyActionButtonsRow: {
    flexDirection: 'row',
    gap: 6,
  },
  applyBtn: {
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 8,
  },
  applyBtnText: {
    color: '#ffffff',
    fontSize: 11,
    fontWeight: '800',
  },
  walletMonthHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    padding: 10,
    borderRadius: 14,
    borderWidth: 1,
    marginBottom: 8,
  },
  todayChip: {
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 8,
  },
  todayChipText: {
    fontSize: 11,
    fontWeight: '800',
  },
  walletMonthTitle: {
    fontSize: 16,
    fontWeight: '900',
  },
  weekdayHeaderRow: {
    flexDirection: 'row',
    borderRadius: 8,
    paddingVertical: 6,
    paddingHorizontal: 2,
    marginBottom: 4,
    gap: 3,
  },
  weekdayCell: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  weekdayCellText: {
    fontSize: 10.5,
    fontWeight: '800',
  },
  calendarGridContainer: {
    borderRadius: 14,
    borderWidth: 1,
    padding: 6,
    marginBottom: 14,
  },
  calendarWeekRow: {
    flexDirection: 'row',
    gap: 3,
    marginBottom: 3,
  },
  walletDayCard: {
    flex: 1,
    minHeight: 84,
    borderWidth: 0.5,
    borderRadius: 6,
    padding: 2,
    overflow: 'hidden',
  },
  walletDayCardPad: {
    backgroundColor: 'transparent',
    borderWidth: 0,
  },
  dayCardTopRow: {
    alignItems: 'flex-end',
    paddingHorizontal: 2,
  },
  dayCardNumText: {
    fontSize: 10,
    fontWeight: '700',
    color: '#64748b',
  },
  shiftNamePill: {
    backgroundColor: '#f1f5f9',
    borderRadius: 3,
    paddingHorizontal: 2,
    paddingVertical: 1,
    marginBottom: 2,
  },
  shiftNamePillText: {
    fontSize: 7,
    fontWeight: '700',
    color: '#334155',
    textAlign: 'center',
  },
  statusBadgePill: {
    borderRadius: 3,
    paddingHorizontal: 2,
    paddingVertical: 1,
    marginTop: 1,
  },
  statusBadgePillText: {
    color: '#ffffff',
    fontSize: 6.5,
    fontWeight: '800',
    textAlign: 'center',
  },
  timingsPill: {
    borderRadius: 3,
    paddingHorizontal: 2,
    paddingVertical: 1,
    marginTop: 1,
  },
  timingsPillText: {
    fontSize: 6.5,
    fontWeight: '700',
    color: '#1e293b',
    textAlign: 'center',
  },
  detailsCard: {
    borderRadius: 14,
    borderWidth: 1,
    padding: 12,
    marginBottom: 10,
  },
  detailsCardSubTitle: {
    fontSize: 14,
    fontWeight: '800',
    marginBottom: 8,
  },
  tableHeaderRow: {
    flexDirection: 'row',
    paddingVertical: 6,
    paddingHorizontal: 8,
    borderRadius: 8,
  },
  tableHeaderCell: {
    fontSize: 10,
    fontWeight: '800',
    color: '#64748b',
    textAlign: 'center',
  },
  tableDataRow: {
    flexDirection: 'row',
    paddingVertical: 6,
    paddingHorizontal: 8,
    alignItems: 'center',
    borderBottomWidth: 0.5,
    borderBottomColor: 'rgba(156, 163, 175, 0.2)',
  },
  tableDataCell: {
    fontSize: 11,
    textAlign: 'center',
  },
  modalDetailRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
    paddingVertical: 5,
    borderBottomWidth: 0.5,
    borderBottomColor: 'rgba(156, 163, 175, 0.2)',
    gap: 8,
  },
  modalDetailLabel: {
    fontSize: 12,
    fontWeight: '600',
    flexShrink: 0,
    marginTop: 1,
  },
  modalDetailValue: {
    fontSize: 12,
    fontWeight: '700',
    flex: 1,
    textAlign: 'right',
    lineHeight: 18,
  },
  formLabel: {
    fontSize: 12,
    fontWeight: '800',
    marginTop: 4,
  },
  categoryPillsRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
  },
  catPill: {
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 8,
  },
  catPillText: {
    fontSize: 11,
    fontWeight: '700',
  },
  formInput: {
    borderWidth: 1,
    borderRadius: 10,
    paddingHorizontal: 10,
    paddingVertical: 8,
    fontSize: 13,
  },
  legendRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginBottom: 12,
  },
  legendItem: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  legendDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
  },
  legendText: {
    fontSize: 10,
    fontWeight: '600',
  },
  calendarCard: {
    borderRadius: 16,
    padding: 12,
    marginBottom: 20,
    borderWidth: 1,
  },
  weekHeaderRow: {
    flexDirection: 'row',
    justifyContent: 'space-around',
    marginBottom: 10,
    paddingBottom: 8,
    borderBottomWidth: 1,
  },
  weekHeaderText: {
    fontSize: 12,
    fontWeight: '700',
  },
  daysGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
  },
  dayCell: {
    width: (width - 64) / 7,
    height: 42,
    justifyContent: 'center',
    alignItems: 'center',
    marginVertical: 2,
  },
  dayText: {
    fontSize: 12,
    fontWeight: '700',
  },
  statusDot: {
    width: 5,
    height: 5,
    borderRadius: 2.5,
    marginTop: 3,
  },
  otChip: {
    position: 'absolute',
    top: 1,
    right: 2,
    borderRadius: 6,
    paddingHorizontal: 3,
  },
  otChipText: {
    color: '#ffffff',
    fontSize: 8,
    fontWeight: '900',
  },
  otReportCard: {
    borderRadius: 16,
    padding: 16,
    borderWidth: 1,
    marginBottom: 20,
  },
  otRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginBottom: 8,
  },
  otLabel: {
    fontSize: 12,
  },
  otVal: {
    fontSize: 13,
    fontWeight: '700',
  },
  otDivider: {
    height: 1,
    marginVertical: 10,
  },
  otTotalRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  otTotalLabel: {
    fontSize: 14,
    fontWeight: '800',
  },
  otTotalSub: {
    fontSize: 10,
  },
  otTotalVal: {
    fontSize: 20,
    fontWeight: '900',
  },
  // Modal Styles
  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.65)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: 20,
  },
  modalContent: {
    width: '100%',
    maxWidth: 380,
    borderRadius: 20,
    padding: 18,
    borderWidth: 1,
    ...SHADOWS.md,
  },
  modalHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 4,
  },
  modalTitle: {
    fontSize: 16,
    fontWeight: '800',
  },
  modalSub: {
    fontSize: 12,
    marginBottom: 14,
  },
  modalCameraBox: {
    height: 180,
    borderRadius: 14,
    borderWidth: 1,
    justifyContent: 'center',
    alignItems: 'center',
    marginBottom: 14,
    overflow: 'hidden',
  },
  modalFaceOval: {
    width: 90,
    height: 110,
    borderRadius: 45,
    borderWidth: 3,
    justifyContent: 'center',
    alignItems: 'center',
  },
  laserBeam: {
    position: 'absolute',
    width: '100%',
    height: 3,
    top: 90,
  },
  statusMsg: {
    fontSize: 12,
    textAlign: 'center',
    marginVertical: 6,
    fontWeight: '600',
  },
  loadingRow: {
    flexDirection: 'row',
    justifyContent: 'center',
    alignItems: 'center',
    gap: 8,
  },
  resBox: {
    padding: 12,
    borderRadius: 12,
    borderWidth: 1,
    marginBottom: 12,
  },
  resTitle: {
    fontSize: 13,
    fontWeight: '800',
    marginBottom: 4,
  },
  resText: {
    fontSize: 12,
  },
  modalScanBtn: {
    paddingVertical: 12,
    borderRadius: 12,
    alignItems: 'center',
    marginTop: 6,
  },
  modalScanBtnText: {
    color: '#ffffff',
    fontSize: 14,
    fontWeight: '800',
  },
  wifiFallbackBtn: {
    paddingVertical: 12,
    paddingHorizontal: 16,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 10,
    flexDirection: 'row',
    gap: 8,
  },
  wifiFallbackBtnText: {
    color: '#ffffff',
    fontSize: 13,
    fontWeight: '800',
  },
  previewImage: {
    width: '100%',
    height: '100%',
    borderRadius: 14,
  },
  mapCard: {
    borderRadius: 16,
    padding: 14,
    borderWidth: 1,
    marginBottom: 20,
  },
  mapHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 10,
  },
  mapHeaderLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  mapTitle: {
    fontSize: 14,
    fontWeight: '800',
  },
  refreshLocBtn: {
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 8,
  },
  refreshLocText: {
    fontSize: 12,
    fontWeight: '700',
  },
  mapContainer: {
    height: 180,
    borderRadius: 12,
    overflow: 'hidden',
    position: 'relative',
    marginBottom: 12,
    backgroundColor: '#e5e7eb',
  },
  mapImage: {
    width: '100%',
    height: '100%',
  },
  mapLegendOverlay: {
    position: 'absolute',
    bottom: 8,
    left: 8,
    flexDirection: 'row',
    gap: 8,
    backgroundColor: 'rgba(0, 0, 0, 0.75)',
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 6,
  },
  mapLegendItem: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  mapLegendDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
  },
  mapLegendText: {
    color: '#ffffff',
    fontSize: 10,
    fontWeight: '700',
  },
  locationDetailsBox: {
    gap: 6,
  },
  locRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  locRowBorder: {
    paddingTop: 6,
    paddingBottom: 6,
    borderTopWidth: 1,
    borderBottomWidth: 1,
    borderColor: 'rgba(156, 163, 175, 0.2)',
  },
  locLabel: {
    fontSize: 11,
    fontWeight: '600',
  },
  locValue: {
    fontSize: 11,
    fontWeight: '700',
  },
  faceEnrollPill: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderRadius: 18,
    borderWidth: 1.5,
    marginBottom: 14,
    ...SHADOWS.sm,
  },
  pillIconBadge: {
    width: 34,
    height: 34,
    borderRadius: 17,
    justifyContent: 'center',
    alignItems: 'center',
  },
  faceEnrollPillTitle: {
    fontSize: 13,
    fontWeight: '800',
  },
  faceEnrollPillSub: {
    fontSize: 11,
    marginTop: 1,
  },
  pillActionArrow: {
    width: 26,
    height: 26,
    borderRadius: 13,
    justifyContent: 'center',
    alignItems: 'center',
    marginLeft: 4,
  },
});
