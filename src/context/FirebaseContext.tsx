import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useState,
  type ReactNode,
} from 'react';
import {
  onAuthStateChanged,
  signInWithPopup,
  signOut,
  type User as FirebaseUser,
} from 'firebase/auth';
import { auth, googleProvider, OWNER_ADMIN_EMAIL } from '../firebase';
import {
  hydrateServerFromCloudOrSeed,
  pushAdminSnapshotToCloud,
  subscribePublicAreas,
  subscribePublicReviews,
  subscribePublicServices,
  subscribePublicSettings,
  syncSingleReviewToCloud,
  type PublicPlatformSettings,
} from '../lib/cloudSync';
import type { AreaItem, EnrichedReview, ServiceItem } from '../types';

export type CloudSyncStatus = 'idle' | 'syncing' | 'saved' | 'error';

interface FirebaseContextValue {
  firebaseUser: FirebaseUser | null;
  authReady: boolean;
  isCloudAdmin: boolean;
  cloudServices: ServiceItem[];
  cloudAreas: AreaItem[];
  cloudReviews: EnrichedReview[];
  cloudSettings: PublicPlatformSettings | null;
  syncStatus: CloudSyncStatus;
  lastSyncedAt: string | null;
  syncError: string | null;
  connectGoogleCloud: () => Promise<FirebaseUser | null>;
  disconnectGoogleCloud: () => Promise<void>;
  pushAdminCloudBackup: () => Promise<boolean>;
  hydrateAdminCloud: () => Promise<'hydrated' | 'seeded' | null>;
  saveReviewToCloud: (review: EnrichedReview) => Promise<boolean>;
}

const FirebaseContext = createContext<FirebaseContextValue | null>(null);

export function FirebaseProvider({ children }: { children: ReactNode }) {
  const [firebaseUser, setFirebaseUser] = useState<FirebaseUser | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [cloudServices, setCloudServices] = useState<ServiceItem[]>([]);
  const [cloudAreas, setCloudAreas] = useState<AreaItem[]>([]);
  const [cloudReviews, setCloudReviews] = useState<EnrichedReview[]>([]);
  const [cloudSettings, setCloudSettings] =
    useState<PublicPlatformSettings | null>(null);
  const [syncStatus, setSyncStatus] = useState<CloudSyncStatus>('idle');
  const [lastSyncedAt, setLastSyncedAt] = useState<string | null>(null);
  const [syncError, setSyncError] = useState<string | null>(null);

  useEffect(() => {
    const unsub = onAuthStateChanged(auth, (u) => {
      setFirebaseUser(u);
      setAuthReady(true);
    });
    return () => unsub();
  }, []);

  // Attach live public Firestore listeners once auth state is ready
  useEffect(() => {
    if (!authReady) return;
    const unsubServices = subscribePublicServices(setCloudServices);
    const unsubAreas = subscribePublicAreas(setCloudAreas);
    const unsubReviews = subscribePublicReviews(setCloudReviews);
    const unsubSettings = subscribePublicSettings(setCloudSettings);
    return () => {
      unsubServices();
      unsubAreas();
      unsubReviews();
      unsubSettings();
    };
  }, [authReady]);

  const isCloudAdmin = Boolean(
    firebaseUser?.emailVerified &&
      firebaseUser.email?.toLowerCase() === OWNER_ADMIN_EMAIL.toLowerCase()
  );

  const connectGoogleCloud = useCallback(async () => {
    setSyncError(null);
    try {
      const result = await signInWithPopup(auth, googleProvider);
      return result.user;
    } catch (err) {
      const msg =
        err instanceof Error ? err.message : 'Google Sign-In was cancelled.';
      setSyncError(msg);
      return null;
    }
  }, []);

  const disconnectGoogleCloud = useCallback(async () => {
    try {
      await signOut(auth);
      setSyncStatus('idle');
    } catch {
      // ignore sign-out error
    }
  }, []);

  const pushAdminCloudBackup = useCallback(async (): Promise<boolean> => {
    if (!isCloudAdmin) return false;
    setSyncStatus('syncing');
    setSyncError(null);
    try {
      await pushAdminSnapshotToCloud();
      setSyncStatus('saved');
      setLastSyncedAt(new Date().toISOString());
      return true;
    } catch (err) {
      setSyncStatus('error');
      setSyncError(
        err instanceof Error ? err.message : 'Could not save to cloud.'
      );
      return false;
    }
  }, [isCloudAdmin]);

  const hydrateAdminCloud = useCallback(async (): Promise<
    'hydrated' | 'seeded' | null
  > => {
    if (!isCloudAdmin) return null;
    setSyncStatus('syncing');
    setSyncError(null);
    try {
      const result = await hydrateServerFromCloudOrSeed();
      setSyncStatus('saved');
      setLastSyncedAt(new Date().toISOString());
      return result.mode;
    } catch (err) {
      setSyncStatus('error');
      setSyncError(
        err instanceof Error ? err.message : 'Could not restore from cloud.'
      );
      return null;
    }
  }, [isCloudAdmin]);

  const saveReviewToCloud = useCallback(
    async (review: EnrichedReview): Promise<boolean> => {
      if (!firebaseUser?.emailVerified) return false;
      try {
        const saved = await syncSingleReviewToCloud(review);
        if (saved) {
          setLastSyncedAt(new Date().toISOString());
        }
        return saved;
      } catch {
        return false;
      }
    },
    [firebaseUser]
  );

  return (
    <FirebaseContext.Provider
      value={{
        firebaseUser,
        authReady,
        isCloudAdmin,
        cloudServices,
        cloudAreas,
        cloudReviews,
        cloudSettings,
        syncStatus,
        lastSyncedAt,
        syncError,
        connectGoogleCloud,
        disconnectGoogleCloud,
        pushAdminCloudBackup,
        hydrateAdminCloud,
        saveReviewToCloud,
      }}
    >
      {children}
    </FirebaseContext.Provider>
  );
}

export function useFirebaseCloud() {
  const ctx = useContext(FirebaseContext);
  if (!ctx) {
    throw new Error('useFirebaseCloud must be used inside FirebaseProvider');
  }
  return ctx;
}
