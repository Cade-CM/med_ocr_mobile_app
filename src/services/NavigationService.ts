/**
 * NavigationService
 * 
 * Provides navigation capabilities outside of React components.
 * Used by NotificationService to navigate when notifications are tapped.
 */

import { createNavigationContainerRef, CommonActions } from '@react-navigation/native';
import { RootStackParamList } from '../types';
import { logger } from '@utils/logger';

// Create a navigation ref that can be used outside of React components
export const navigationRef = createNavigationContainerRef<RootStackParamList>();

/**
 * Check if navigation is ready
 */
export function isNavigationReady(): boolean {
  return navigationRef.isReady();
}

/**
 * Navigate to a screen
 */
export function navigate<RouteName extends keyof RootStackParamList>(
  name: RouteName,
  params: RootStackParamList[RouteName]
): void {
  if (navigationRef.isReady()) {
    // Type assertion needed due to react-navigation typing complexity
    navigationRef.navigate(name as any, params as any);
  } else {
    logger.warn('[NavigationService] Navigation not ready, cannot navigate to:', name);
  }
}

/**
 * Reset navigation stack and navigate
 */
export function resetAndNavigate<RouteName extends keyof RootStackParamList>(
  name: RouteName,
  params?: RootStackParamList[RouteName]
): void {
  if (navigationRef.isReady()) {
    navigationRef.dispatch(
      CommonActions.reset({
        index: 1,
        routes: [
          { name: 'Home' }, // Main tabs
          { name, params } as any,
        ],
      })
    );
  } else {
    logger.warn('[NavigationService] Navigation not ready for reset');
  }
}

/**
 * Navigate to medication confirmation screen from notification
 */
export function navigateToMedicationConfirmation(
  medicationId: string,
  scheduledTime: Date
): void {
  if (navigationRef.isReady()) {
    // Use reset to ensure consistent navigation state
    navigationRef.dispatch(
      CommonActions.reset({
        index: 1,
        routes: [
          { name: 'Home' },
          { 
            name: 'MedicationConfirmation',
            params: { medicationId, scheduledTime }
          },
        ],
      })
    );
  } else {
    logger.warn('[NavigationService] Navigation not ready for medication confirmation');
  }
}

export default {
  navigationRef,
  isNavigationReady,
  navigate,
  resetAndNavigate,
  navigateToMedicationConfirmation,
};
