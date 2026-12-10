import React, { useState, useEffect } from 'react';
import { View, StyleSheet, StatusBar, Keyboard, Platform } from 'react-native';
import { SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context';
import AsyncStorage from '@react-native-async-storage/async-storage';

import { ThemeColors, getThemeForPalette, getPaletteById } from './src/theme/colors';
import { getFCMToken, setupNotificationListeners } from './src/services/notificationService';

import { AppProvider, useAppContext, canRoleApproveDocInApp } from './src/context/AppContext';
import { SplashView } from './src/components/SplashView';
import { Header } from './src/components/Header';
import { TabBar, TabType } from './src/components/TabBar';
import { SideDrawer } from './src/components/SideDrawer';
import { InAppNotificationBanner, InAppNotificationData } from './src/components/InAppNotificationBanner';

import { LoginScreen } from './src/screens/LoginScreen';
import { HomeScreen } from './src/screens/HomeScreen';
import { AttendanceScreen } from './src/screens/AttendanceScreen';
import { PayrollScreen } from './src/screens/PayrollScreen';
import { LeavesScreen } from './src/screens/LeavesScreen';
import { NotificationsScreen } from './src/screens/NotificationsScreen';
import { HolidaysScreen } from './src/screens/HolidaysScreen';
import { DocumentsScreen } from './src/screens/DocumentsScreen';
import { TasksScreen } from './src/screens/TasksScreen';
import { ChatScreen } from './src/screens/ChatScreen';
import { TeamChatScreen } from './src/screens/TeamChatScreen';
import { ProfileScreen } from './src/screens/ProfileScreen';
import { GrievanceScreen } from './src/screens/GrievanceScreen';
import { RequestsScreen } from './src/screens/RequestsScreen';
import { ForceUpdateModal } from './src/components/ForceUpdateModal';
import { checkAppVersion } from './src/services/api';
import { getAppVersion, isVersionOutdated } from './src/utils/version';

const THEME_PALETTE_KEY = '@swift_theme_palette';
const DARK_MODE_KEY = '@swift_dark_mode';

export type AppNavTab = TabType | 'notifications' | 'holidays' | 'documents' | 'tasks' | 'chat' | 'team-chat' | 'profile' | 'grievance' | 'requests';

function MainAppContent() {
  const [showSplash, setShowSplash] = useState(true);
  const [isDarkMode, setIsDarkMode] = useState(false); // Light theme default
  const [selectedPaletteId, setSelectedPaletteId] = useState<string>('bio_lime'); // Bio Lime default (reference dashboard theme)
  const [activeTab, setActiveTab] = useState<AppNavTab>('home');
  const [profileInitialTab, setProfileInitialTab] = useState<any>(undefined);
  const [targetTeamChatGroupId, setTargetTeamChatGroupId] = useState<string | undefined>(undefined);
  const [inAppBannerData, setInAppBannerData] = useState<InAppNotificationData | null>(null);
  const [isSideDrawerOpen, setIsSideDrawerOpen] = useState(false);
  const [isKeyboardVisible, setIsKeyboardVisible] = useState(false);

  // App Version & Force Update State
  const [updateRequired, setUpdateRequired] = useState(false);
  const [latestVersion, setLatestVersion] = useState<string>('');
  const [updateUrl, setUpdateUrl] = useState<string>('');
  const [isCheckingVersion, setIsCheckingVersion] = useState(false);

  const performVersionCheck = async () => {
    try {
      setIsCheckingVersion(true);
      const res = await checkAppVersion();
      if (res && res.success && res.version) {
        const currentVer = getAppVersion().trim();
        const serverVer = res.version.trim();
        setLatestVersion(serverVer);
        setUpdateUrl(res.updateUrl || '');
        if (isVersionOutdated(currentVer, serverVer)) {
          console.log(`[VersionCheck] Mandatory update required: installed=${currentVer} < required=${serverVer}`);
          setUpdateRequired(true);
        } else {
          setUpdateRequired(false);
        }
      }
    } catch (e) {
      console.warn('[VersionCheck] Error checking app version:', e);
    } finally {
      setIsCheckingVersion(false);
    }
  };

  useEffect(() => {
    performVersionCheck();
  }, []);

  useEffect(() => {
    // Load persisted theme settings
    AsyncStorage.getItem(THEME_PALETTE_KEY).then((savedPalette) => {
      if (savedPalette) setSelectedPaletteId(savedPalette);
    });
    AsyncStorage.getItem(DARK_MODE_KEY).then((savedDarkMode) => {
      if (savedDarkMode !== null) setIsDarkMode(savedDarkMode === 'true');
    });

    const showSub = Keyboard.addListener(
      Platform.OS === 'ios' ? 'keyboardWillShow' : 'keyboardDidShow',
      () => setIsKeyboardVisible(true)
    );
    const hideSub = Keyboard.addListener(
      Platform.OS === 'ios' ? 'keyboardWillHide' : 'keyboardDidHide',
      () => setIsKeyboardVisible(false)
    );

    return () => {
      showSub.remove();
      hideSub.remove();
    };
  }, []);

  const { isLoggedIn, currentUser, companyConfig, login, logout, docRequests, userRole } = useAppContext();

  // Initialize Firebase push notification listener
  useEffect(() => {
    getFCMToken(currentUser?.id || currentUser?.empCode);

    const cleanup = setupNotificationListeners(
      (remoteMessage) => {
        console.log('[FCM] Foreground push message received:', remoteMessage);
        const data = remoteMessage.data || {};
        const myId = currentUser?.id || currentUser?.empCode;

        // Never notify sender about their own message
        if (data.senderId && myId && String(data.senderId) === String(myId)) {
          return;
        }

        const isTeamChat = data.type === 'team_chat_message' || !!data.groupId;

        // If user is already actively viewing this chat in Team Chat tab, don't show duplicate banner
        if (activeTab === 'team-chat' && targetTeamChatGroupId && String(targetTeamChatGroupId) === String(data.groupId)) {
          return;
        }

        const title =
          remoteMessage.notification?.title ||
          data.title ||
          (isTeamChat ? data.groupSubject || 'Team Chat' : 'SWIFT HR Notice');
        const body =
          remoteMessage.notification?.body ||
          data.body ||
          (isTeamChat ? (data.text ? `${data.senderName ? data.senderName + ': ' : ''}${data.text}` : 'New team message') : 'New announcement published.');

        setInAppBannerData({
          title: String(title),
          body: String(body),
          senderName: data.senderName ? String(data.senderName) : undefined,
          groupSubject: data.groupSubject ? String(data.groupSubject) : undefined,
          groupId: data.groupId ? String(data.groupId) : undefined,
        });
      },
      (remoteMessage) => {
        console.log('[FCM] Push message tapped by user:', remoteMessage);
        const data = remoteMessage.data || {};
        if (data.type === 'team_chat_message' || data.groupId) {
          setTargetTeamChatGroupId(String(data.groupId));
          setActiveTab('team-chat');
        } else {
          setActiveTab('notifications');
        }
      }
    );

    return () => {
      cleanup();
    };
  }, [currentUser?.id, currentUser?.empCode, activeTab, targetTeamChatGroupId]);

  const theme: ThemeColors = getThemeForPalette(selectedPaletteId, isDarkMode);

  const toggleTheme = () => {
    setIsDarkMode((prev) => {
      const next = !prev;
      AsyncStorage.setItem(DARK_MODE_KEY, String(next));
      return next;
    });
  };

  const handleSelectPalette = (paletteId: string) => {
    setSelectedPaletteId(paletteId);
    AsyncStorage.setItem(THEME_PALETTE_KEY, paletteId);
  };


  const pendingApprovalsCount = (docRequests || []).filter(
    (d) => d.status === 'pending' && canRoleApproveDocInApp(userRole, d.letterKey)
  ).length;

  const pendingSignatureCount = (docRequests || []).filter(
    (d) =>
      (d.employeeId === currentUser?.id || d.employeeId === currentUser?.empCode) &&
      d.status === 'approved' &&
      !d.employeeAccepted
  ).length;

  const totalUnreadNotifications = pendingApprovalsCount + pendingSignatureCount + 1;

  if (showSplash) {
    return <SplashView theme={theme} onFinish={() => setShowSplash(false)} />;
  }

  // Force-Update Blocker: Prevent entering the app if version does not match backend APP_VERSION
  if (updateRequired) {
    return (
      <View style={{ flex: 1, backgroundColor: theme.bg }}>
        <ForceUpdateModal
          visible={true}
          currentVersion={getAppVersion()}
          latestVersion={latestVersion}
          updateUrl={updateUrl}
          theme={theme}
          isChecking={isCheckingVersion}
          onCheckAgain={performVersionCheck}
        />
      </View>
    );
  }

  if (!isLoggedIn) {
    return <LoginScreen theme={theme} onLogin={login} />;
  }

  const renderActiveScreen = () => {
    switch (activeTab) {
      case 'home':
        return (
          <HomeScreen
            theme={theme}
            onNavigate={(tab) => setActiveTab(tab)}
          />
        );
      case 'attendance':
        return (
          <AttendanceScreen
            theme={theme}
          />
        );
      case 'payroll':
        return <PayrollScreen theme={theme} />;
      case 'leaves':
        return <LeavesScreen theme={theme} />;
      case 'notifications':
        return <NotificationsScreen theme={theme} onNavigate={(tab) => setActiveTab(tab)} />;
      case 'holidays':
        return <HolidaysScreen theme={theme} />;
      case 'documents':
        return <DocumentsScreen theme={theme} />;
      case 'tasks':
        return <TasksScreen theme={theme} />;
      case 'chat':
        return <ChatScreen theme={theme} />;
      case 'team-chat':
        return (
          <TeamChatScreen
            theme={theme}
            initialGroupId={targetTeamChatGroupId}
            onBack={() => {
              setTargetTeamChatGroupId(undefined);
              setActiveTab('home');
            }}
          />
        );
      case 'requests':
        return <RequestsScreen theme={theme} onNavigate={(tab) => setActiveTab(tab)} />;
      case 'grievance':
        return <RequestsScreen theme={theme} initialCategory="grievance" onNavigate={(tab) => setActiveTab(tab)} />;
      case 'profile':
        return (
          <ProfileScreen
            theme={theme}
            initialTab={profileInitialTab}
            onToggleTheme={toggleTheme}
            selectedPaletteId={selectedPaletteId}
            onSelectPalette={handleSelectPalette}
            onLogout={logout}
          />
        );
      case 'more':
      default:
        return (
          <HomeScreen
            theme={theme}
            onNavigate={(tab) => setActiveTab(tab)}
          />
        );
    }
  };

  const getBottomTab = (): TabType => {
    if (activeTab === 'home' || activeTab === 'attendance' || activeTab === 'payroll' || activeTab === 'leaves') {
      return activeTab;
    }
    return 'more';
  };

  const darkThemeColor = getPaletteById(selectedPaletteId).hexes[0];

  return (
    <SafeAreaView edges={['top']} style={[styles.container, { backgroundColor: darkThemeColor }]}>
      <StatusBar
        barStyle="light-content"
        backgroundColor={darkThemeColor}
      />


      {/* App Header */}
      <Header
        theme={theme}
        selectedPaletteId={selectedPaletteId}
        employeeName={currentUser?.name || 'Alex Mercer'}
        profilePhoto={currentUser?.photoDataUrl}
        companyName={currentUser?.companyName || companyConfig?.companyName || 'SWIFT HRMS'}
        faviconUrl={companyConfig?.faviconDataUrl || companyConfig?.logoDataUrl}
        unreadCount={totalUnreadNotifications}
        onNotificationPress={() => setActiveTab('notifications')}
        onProfilePress={() => setActiveTab('profile')}
        onMenuPress={() => setIsSideDrawerOpen(true)}
      />

      {/* Main Body */}
      <View style={[styles.body, { backgroundColor: theme.bg }]}>{renderActiveScreen()}</View>

      {/* Bottom Navigation: Hide completely when entered into chat screen or team-chat, or when keyboard is open */}
      {!isKeyboardVisible && activeTab !== 'team-chat' && activeTab !== 'chat' && (
        <TabBar
          theme={theme}
          selectedPaletteId={selectedPaletteId}
          activeTab={getBottomTab()}
          onTabChange={(tab) => {
            if (tab === 'more') {
              setActiveTab('profile');
            } else {
              setActiveTab(tab);
            }
          }}
          leavePendingCount={1}
        />
      )}


      {/* Side Panel Drawer */}
      <SideDrawer
        visible={isSideDrawerOpen}
        theme={theme}
        onClose={() => setIsSideDrawerOpen(false)}
        onNavigate={(tab, targetTab) => {
          setIsSideDrawerOpen(false);
          if (tab === 'profile' && targetTab) {
            setProfileInitialTab(targetTab);
          }
          setActiveTab(tab);
        }}
        onToggleTheme={toggleTheme}
        selectedPaletteId={selectedPaletteId}
        onSelectPalette={handleSelectPalette}
        onLogout={logout}
      />

      {/* WhatsApp-Style In-App Heads-Up Dropdown Banner */}
      <InAppNotificationBanner
        notification={inAppBannerData}
        onPress={(item) => {
          setInAppBannerData(null);
          if (item.groupId) {
            setTargetTeamChatGroupId(item.groupId);
            setActiveTab('team-chat');
          } else {
            setActiveTab('notifications');
          }
        }}
        onDismiss={() => setInAppBannerData(null)}
      />

      {/* Mandatory App Force-Update Modal */}
      <ForceUpdateModal
        visible={updateRequired}
        currentVersion={getAppVersion()}
        latestVersion={latestVersion}
        updateUrl={updateUrl}
        theme={theme}
        isChecking={isCheckingVersion}
        onCheckAgain={performVersionCheck}
      />

    </SafeAreaView>
  );
}

export function App() {
  return (
    <SafeAreaProvider>
      <AppProvider>
        <MainAppContent />
      </AppProvider>
    </SafeAreaProvider>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  body: {
    flex: 1,
  },
});

export default App;
