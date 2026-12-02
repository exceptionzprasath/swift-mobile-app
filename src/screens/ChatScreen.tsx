import React, { useState, useRef, useEffect } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TouchableOpacity,
  TextInput,
  ActivityIndicator,
  KeyboardAvoidingView,
  Platform,
  Keyboard,
  Dimensions,
  useWindowDimensions,
  LayoutChangeEvent,
  LayoutAnimation,
} from 'react-native';
import { ThemeColors, SHADOWS } from '../theme/colors';
import { Icon } from '../components/Icon';
import { useAppContext } from '../context/AppContext';
import { askSwiftAIChat } from '../services/api';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

interface ChatScreenProps {
  theme: ThemeColors;
}

interface ChatMessage {
  id: string | number;
  sender: 'user' | 'bot';
  text: string;
  time: string;
  isError?: boolean;
}

export function ChatScreen({ theme }: ChatScreenProps) {
  const { currentUser, leaves, holidays, companyConfig, userRole } = useAppContext();
  const [inputText, setInputText] = useState('');
  const [isLoading, setIsLoading] = useState(false);
  const [isKeyboardVisible, setIsKeyboardVisible] = useState(false);
  const [keyboardHeight, setKeyboardHeight] = useState(0);
  const scrollViewRef = useRef<ScrollView>(null);
  const isNearBottomRef = useRef<boolean>(true);

  const [containerHeight, setContainerHeight] = useState(0);
  const maxContainerHeightRef = useRef<number>(0);
  const isWindowShrunkRef = useRef(false);
  const [needsManualAvoidance, setNeedsManualAvoidance] = useState(false);

  const handleContainerLayout = (e: LayoutChangeEvent) => {
    const h = e.nativeEvent?.layout?.height || 0;
    if (h > 0) {
      if (h > maxContainerHeightRef.current) {
        maxContainerHeightRef.current = h;
      }
      setContainerHeight(h);
      if (maxContainerHeightRef.current > 0 && maxContainerHeightRef.current - h > 80) {
        isWindowShrunkRef.current = true;
      }
    }
  };

  let bottomInset = 0;
  try {
    const insets = useSafeAreaInsets();
    bottomInset = insets?.bottom || 0;
  } catch (e) {}

  const safeBottomMargin = Math.max(bottomInset, 12) + 14;

  const androidKeyboardMargin = needsManualAvoidance
    ? (keyboardHeight > 0 ? keyboardHeight + 14 : 14)
    : 14;

  const currentBottomMargin = isKeyboardVisible
    ? (Platform.OS === 'ios' ? 14 : androidKeyboardMargin)
    : safeBottomMargin;

  const userName = currentUser?.name?.split(' ')[0] || 'Employee';

  // Compute live contextual data to inject into SWIFT AI
  const approvedLeaves = (leaves || []).filter(
    (l: any) =>
      (l.employeeId === currentUser?.id || l.employeeName === currentUser?.name || l.employeeId === currentUser?.empCode) &&
      l.status === 'Approved'
  );
  const usedCL = approvedLeaves
    .filter((l: any) => l.type?.toLowerCase().includes('casual'))
    .reduce((s: number, l: any) => s + (parseFloat(l.days) || 1), 0);
  const usedSL = approvedLeaves
    .filter((l: any) => l.type?.toLowerCase().includes('sick'))
    .reduce((s: number, l: any) => s + (parseFloat(l.days) || 1), 0);
  const usedPL = approvedLeaves
    .filter((l: any) => l.type?.toLowerCase().includes('paid') || l.type?.toLowerCase().includes('annual') || l.type?.toLowerCase().includes('earned'))
    .reduce((s: number, l: any) => s + (parseFloat(l.days) || 1), 0);

  const customCL = currentUser?.leaveBalances?.CL !== undefined ? Number(currentUser.leaveBalances.CL) : null;
  const customSL = currentUser?.leaveBalances?.SL !== undefined ? Number(currentUser.leaveBalances.SL) : null;
  const customPL = currentUser?.leaveBalances?.EL !== undefined ? Number(currentUser.leaveBalances.EL) : null;

  const totalCL = companyConfig?.leaveQuota?.casual || 12;
  const totalSL = companyConfig?.leaveQuota?.sick || 8;
  const totalPL = companyConfig?.leaveQuota?.paid || 18;

  const remainingCL = customCL !== null ? Math.max(0, customCL) : Math.max(0, totalCL - usedCL);
  const remainingSL = customSL !== null ? Math.max(0, customSL) : Math.max(0, totalSL - usedSL);
  const remainingPL = customPL !== null ? Math.max(0, customPL) : Math.max(0, totalPL - usedPL);

  const todayStr = new Date().toISOString().split('T')[0];
  const upcomingHols = (holidays || []).filter((h: any) => h.date >= todayStr);

  const empCodeStr = currentUser?.empCode || currentUser?.id || 'EMP001';
  const initialBotGreeting = `Hello ${userName} (${empCodeStr})! 👋 I am **SWIFT AI**, your intelligent HR & Operations Assistant powered by InkPen.\n\nI can help you with:\n• Checking leave balances & policies\n• Drafting leave & regularization requests\n• Upcoming holidays & payroll schedules\n• General company HR questions\n\nHow can I assist you today?`;

  const chatStorageKey = `@swift_ai_chat_${currentUser?.id || currentUser?.empCode || 'default'}`;

  const [aiMessages, setAiMessages] = useState<ChatMessage[]>([
    {
      id: 'init-1',
      sender: 'bot',
      text: initialBotGreeting,
      time: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
    },
  ]);

  // Load chat history from AsyncStorage on mount
  useEffect(() => {
    async function loadChatHistory() {
      try {
        const saved = await AsyncStorage.getItem(chatStorageKey);
        if (saved) {
          const parsed = JSON.parse(saved);
          if (Array.isArray(parsed) && parsed.length > 0) {
            setAiMessages(parsed);
          }
        }
      } catch (err) {
        console.warn('[SWIFT AI] Failed to load chat history from storage:', err);
      }
    }
    loadChatHistory();
  }, [chatStorageKey]);

  // Save AI messages to AsyncStorage whenever updated
  const saveAiMessagesToStorage = async (msgs: ChatMessage[]) => {
    try {
      await AsyncStorage.setItem(chatStorageKey, JSON.stringify(msgs));
    } catch (err) {
      console.warn('[SWIFT AI] Failed to save chat history to storage:', err);
    }
  };

  // Auto scroll to bottom when messages update
  useEffect(() => {
    const timer = setTimeout(() => {
      scrollViewRef.current?.scrollToEnd({ animated: true });
    }, 100);
    return () => clearTimeout(timer);
  }, [aiMessages, isLoading]);

  // Auto scroll and track keyboard visibility & exact height
  useEffect(() => {
    let checkTimeout: any;

    const showEvent = Platform.OS === 'ios' ? 'keyboardWillShow' : 'keyboardDidShow';
    const hideEvent = Platform.OS === 'ios' ? 'keyboardWillHide' : 'keyboardDidHide';

    const showSub = Keyboard.addListener(showEvent, (e) => {
      setIsKeyboardVisible(true);
      const height = e?.endCoordinates?.height || 0;
      setKeyboardHeight(height);
      isNearBottomRef.current = true;
      setTimeout(() => {
        scrollViewRef.current?.scrollToEnd({ animated: false });
      }, 50);

      if (Platform.OS === 'android') {
        clearTimeout(checkTimeout);
        checkTimeout = setTimeout(() => {
          if (!isWindowShrunkRef.current && height > 0) {
            LayoutAnimation.configureNext(LayoutAnimation.Presets.easeInEaseOut);
            setNeedsManualAvoidance(true);
          }
        }, 150);
      }
    });

    const hideSub = Keyboard.addListener(hideEvent, () => {
      clearTimeout(checkTimeout);
      setIsKeyboardVisible(false);
      setKeyboardHeight(0);
      isWindowShrunkRef.current = false;
      setNeedsManualAvoidance(false);
    });

    return () => {
      clearTimeout(checkTimeout);
      showSub.remove();
      hideSub.remove();
    };
  }, []);

  const handleSend = async () => {
    if (!inputText.trim() || isLoading) return;

    const query = inputText.trim();
    const timeStr = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
    const userMsg: ChatMessage = { id: `u-${Date.now()}`, sender: 'user', text: query, time: timeStr };

    setInputText('');

    // AI Channel
    const updatedMessages = [...aiMessages, userMsg];
    setAiMessages(updatedMessages);
    saveAiMessagesToStorage(updatedMessages);
    setIsLoading(true);

    try {
      const contextData = {
        companyName: currentUser?.companyName || companyConfig?.companyName || 'Swift HRMS',
        employeeName: currentUser?.name || 'Employee',
        empCode: currentUser?.empCode || currentUser?.id || 'EMP001',
        designation: currentUser?.designation || currentUser?.roleName || 'Software Engineer',
        department: currentUser?.department || 'Engineering',
        role: userRole || currentUser?.roleName || 'employee',
        remainingCL,
        remainingSL,
        remainingPL,
        totalCL,
        totalSL,
        totalPL,
        upcomingHolidays: upcomingHols.slice(0, 5),
        fixedSalary: currentUser?.fixedSalary || currentUser?.basic || 45000,
        bankAccount: currentUser?.bankAccount || currentUser?.bankAcc || 'Registered Salary Account',
      };

      const result = await askSwiftAIChat(updatedMessages, contextData);

      const botMsg: ChatMessage = {
        id: `bot-${Date.now()}`,
        sender: 'bot',
        text: result.reply,
        time: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
        isError: !result.success,
      };

      const finalMessages = [...updatedMessages, botMsg];
      setAiMessages(finalMessages);
      saveAiMessagesToStorage(finalMessages);
    } catch (err: any) {
      const errorMsg: ChatMessage = {
        id: `err-${Date.now()}`,
        sender: 'bot',
        text: 'Sorry, I had trouble reaching the AI server. Please check your internet connection or try again shortly.',
        time: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
        isError: true,
      };
      const finalMessages = [...updatedMessages, errorMsg];
      setAiMessages(finalMessages);
      saveAiMessagesToStorage(finalMessages);
    } finally {
      setIsLoading(false);
    }
  };

  const handleQuickPrompt = (promptText: string) => {
    setInputText(promptText);
  };

  const handleClearChat = async () => {
    const defaultMsg: ChatMessage[] = [
      {
        id: `init-${Date.now()}`,
        sender: 'bot',
        text: initialBotGreeting,
        time: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
      },
    ];
    setAiMessages(defaultMsg);
    try {
      await AsyncStorage.removeItem(chatStorageKey);
    } catch (err) {
      console.warn('[SWIFT AI] Failed to clear chat history from storage:', err);
    }
  };

  const quickPrompts = [
    'How many leaves do I have left?',
    'What is my CL and SL leave balance?',
    'Draft a formal 2-day leave application',
    'Write a sick leave email for today',
    'Draft an attendance regularization note',
    'Write a Work From Home (WFH) request email',
    'When is the next company holiday?',
    'Show upcoming public holidays',
    'What are standard office hours and lunch break?',
    'What is the grace period for late check-in?',
    'When is monthly salary credited?',
    'How is PF and salary deduction calculated?',
    'Where can I download my payslip in the app?',
    'What is the probation period policy?',
    'How do I submit a workplace grievance?',
    'Draft a professional resignation letter',
  ];

  return (
    <KeyboardAvoidingView
      style={[styles.container, { backgroundColor: theme.bg }]}
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      keyboardVerticalOffset={Platform.OS === 'ios' ? 90 : 0}
      onLayout={handleContainerLayout}
    >
      {/* SWIFT AI Dedicated Header */}
      <View style={[styles.headerCard, { backgroundColor: theme.card, borderColor: theme.cardBorder }]}>
        <View style={styles.aiStatusRow}>
          <View style={styles.aiHeaderInfo}>
            <View style={[styles.aiHeaderIconWrap, { backgroundColor: theme.primaryLight }]}>
              <Icon name="bot" size={18} color={theme.primary} />
            </View>
            <View>
              <Text style={[styles.aiHeaderTitle, { color: theme.textPrimary }]}>SWIFT AI Assistant</Text>
              <View style={styles.aiBadge}>
                <View style={[styles.statusDot, { backgroundColor: '#10b981' }]} />
                <Text style={[styles.aiBadgeText, { color: theme.textMuted }]}>
                  Ink AI • Live HR Context Connected
                </Text>
              </View>
            </View>
          </View>

          <TouchableOpacity style={styles.clearBtn} onPress={handleClearChat} activeOpacity={0.7}>
            <Text style={[styles.clearBtnText, { color: theme.primary }]}>Reset</Text>
          </TouchableOpacity>
        </View>
      </View>

      {/* Messages Scroll Area */}
      <ScrollView
        ref={scrollViewRef}
        style={styles.chatArea}
        contentContainerStyle={[styles.chatContent, { paddingBottom: 24 }]}
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="on-drag"
        onLayout={() => {
          if (isNearBottomRef.current) {
            scrollViewRef.current?.scrollToEnd({ animated: false });
          }
        }}
        onContentSizeChange={() => {
          if (isNearBottomRef.current) {
            scrollViewRef.current?.scrollToEnd({ animated: false });
          }
        }}
        onScroll={(e) => {
          const { layoutMeasurement, contentOffset, contentSize } = e.nativeEvent;
          isNearBottomRef.current =
            layoutMeasurement.height + contentOffset.y >= contentSize.height - 80;
        }}
        scrollEventThrottle={16}
      >
        {aiMessages.map((m) => (
          <View
            key={m.id}
            style={[styles.msgWrapper, m.sender === 'user' ? styles.userWrapper : styles.botWrapper]}
          >
            {m.sender === 'bot' && (
              <View style={[styles.botAvatar, { backgroundColor: theme.primaryLight }]}>
                <Icon name="bot" size={14} color={theme.primary} />
              </View>
            )}

            <View
              style={[
                styles.msgBubble,
                m.sender === 'user'
                  ? [styles.userBubble, { backgroundColor: theme.primary }]
                  : [
                    styles.botBubble,
                    {
                      backgroundColor: theme.card,
                      borderColor: m.isError ? '#f87171' : theme.cardBorder,
                    },
                  ],
              ]}
            >
              <Text
                style={[
                  styles.msgText,
                  { color: m.sender === 'user' ? '#ffffff' : theme.textPrimary },
                ]}
                selectable
              >
                {m.text}
              </Text>
              <Text
                style={[
                  styles.msgTime,
                  { color: m.sender === 'user' ? 'rgba(255,255,255,0.7)' : theme.textMuted },
                ]}
              >
                {m.time}
              </Text>
            </View>
          </View>
        ))}

        {/* Typing Loading Indicator */}
        {isLoading && (
          <View style={[styles.msgWrapper, styles.botWrapper]}>
            <View style={[styles.botAvatar, { backgroundColor: theme.primaryLight }]}>
              <Icon name="bot" size={14} color={theme.primary} />
            </View>
            <View
              style={[
                styles.msgBubble,
                styles.botBubble,
                { backgroundColor: theme.card, borderColor: theme.cardBorder, flexDirection: 'row', alignItems: 'center', gap: 8 },
              ]}
            >
              <ActivityIndicator size="small" color={theme.primary} />
              <Text style={[styles.typingText, { color: theme.textMuted }]}>SWIFT AI is thinking...</Text>
            </View>
          </View>
        )}
      </ScrollView>

      {/* Quick Prompts Carousel */}
      {!isKeyboardVisible && (
        <View style={styles.promptContainer}>
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={styles.promptContent}
          >
            {quickPrompts.map((p, idx) => (
              <TouchableOpacity
                key={idx}
                style={[styles.promptChip, { backgroundColor: theme.card, borderColor: theme.cardBorder }]}
                onPress={() => handleQuickPrompt(p)}
                activeOpacity={0.7}
              >
                <Text style={[styles.promptText, { color: theme.primary }]}>✨ {p}</Text>
              </TouchableOpacity>
            ))}
          </ScrollView>
        </View>
      )}

      {/* Input Bar */}
      <View
        style={[
          styles.inputContainer,
          {
            backgroundColor: theme.card,
            borderColor: theme.cardBorder,
            marginBottom: currentBottomMargin,
          },
        ]}
      >
        <TextInput
          style={[styles.textInput, { color: theme.textPrimary }]}
          placeholder="Ask SWIFT AI about leaves, policy, payroll..."
          placeholderTextColor={theme.textMuted}
          value={inputText}
          onChangeText={setInputText}
          onFocus={() => {
            isNearBottomRef.current = true;
            setTimeout(() => {
              scrollViewRef.current?.scrollToEnd({ animated: false });
            }, 60);
          }}
          multiline
          maxLength={1000}
        />
        <TouchableOpacity
          style={[
            styles.sendBtn,
            { backgroundColor: inputText.trim() && !isLoading ? theme.primary : theme.textMuted },
          ]}
          onPress={handleSend}
          disabled={!inputText.trim() || isLoading}
          activeOpacity={0.8}
        >
          {isLoading ? (
            <ActivityIndicator size="small" color="#ffffff" />
          ) : (
            <Icon name="send" size={16} color="#ffffff" />
          )}
        </TouchableOpacity>
      </View>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  headerCard: {
    borderBottomWidth: 1,
    paddingVertical: 10,
    paddingHorizontal: 14,
  },
  aiStatusRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  aiHeaderInfo: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    flex: 1,
  },
  aiHeaderIconWrap: {
    width: 36,
    height: 36,
    borderRadius: 18,
    alignItems: 'center',
    justifyContent: 'center',
  },
  aiHeaderTitle: {
    fontSize: 14,
    fontWeight: '700',
    marginBottom: 2,
  },
  aiBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  statusDot: {
    width: 7,
    height: 7,
    borderRadius: 3.5,
  },
  aiBadgeText: {
    fontSize: 11,
    fontWeight: '500',
  },
  clearBtn: {
    paddingVertical: 2,
    paddingHorizontal: 6,
  },
  clearBtnText: {
    fontSize: 11,
    fontWeight: '700',
  },
  chatArea: {
    flex: 1,
    paddingHorizontal: 14,
  },
  chatContent: {
    paddingVertical: 14,
    gap: 12,
  },
  msgWrapper: {
    marginBottom: 8,
    flexDirection: 'row',
    alignItems: 'flex-end',
  },
  userWrapper: {
    justifyContent: 'flex-end',
  },
  botWrapper: {
    justifyContent: 'flex-start',
    gap: 8,
  },
  botAvatar: {
    width: 28,
    height: 28,
    borderRadius: 14,
    justifyContent: 'center',
    alignItems: 'center',
    marginBottom: 4,
  },
  msgBubble: {
    maxWidth: '82%',
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderRadius: 16,
  },
  userBubble: {
    borderBottomRightRadius: 4,
  },
  botBubble: {
    borderBottomLeftRadius: 4,
    borderWidth: 1,
  },
  msgText: {
    fontSize: 13.5,
    lineHeight: 20,
  },
  msgTime: {
    fontSize: 10,
    marginTop: 5,
    alignSelf: 'flex-end',
  },
  typingText: {
    fontSize: 12,
    fontStyle: 'italic',
  },
  promptContainer: {
    paddingVertical: 6,
    maxHeight: 44,
  },
  promptContent: {
    paddingHorizontal: 14,
    gap: 8,
  },
  promptChip: {
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 18,
    borderWidth: 1,
  },
  promptText: {
    fontSize: 11.5,
    fontWeight: '600',
  },
  inputContainer: {
    flexDirection: 'row',
    marginHorizontal: 12,
    paddingLeft: 16,
    paddingRight: 6,
    paddingVertical: 5,
    borderRadius: 24,
    borderWidth: 1,
    gap: 8,
    alignItems: 'center',
    ...SHADOWS.sm,
  },
  textInput: {
    flex: 1,
    paddingHorizontal: 0,
    paddingVertical: 6,
    maxHeight: 90,
    fontSize: 13.5,
  },
  sendBtn: {
    width: 40,
    height: 40,
    borderRadius: 20,
    justifyContent: 'center',
    alignItems: 'center',
  },
});
