export type Json =
  | string
  | number
  | boolean
  | null
  | { [key: string]: Json | undefined }
  | Json[]

export type Database = {
  // Allows to automatically instantiate createClient with right options
  // instead of createClient<Database, { PostgrestVersion: 'XX' }>(URL, KEY)
  __InternalSupabase: {
    PostgrestVersion: "13.0.5"
  }
  public: {
    Tables: {
      adherance_logs: {
        Row: {
          device_id: string | null
          event: string | null
          id: number
          timestamp: string | null
        }
        Insert: {
          device_id?: string | null
          event?: string | null
          id?: number
          timestamp?: string | null
        }
        Update: {
          device_id?: string | null
          event?: string | null
          id?: number
          timestamp?: string | null
        }
        Relationships: []
      }
      audit_log: {
        Row: {
          action: string
          created_at: string
          id: number
          ip_address: unknown
          new_values: Json | null
          old_values: Json | null
          record_id: number
          table_name: string
          user_agent: string | null
          user_key: string
        }
        Insert: {
          action: string
          created_at?: string
          id?: number
          ip_address?: unknown
          new_values?: Json | null
          old_values?: Json | null
          record_id: number
          table_name: string
          user_agent?: string | null
          user_key: string
        }
        Update: {
          action?: string
          created_at?: string
          id?: number
          ip_address?: unknown
          new_values?: Json | null
          old_values?: Json | null
          record_id?: number
          table_name?: string
          user_agent?: string | null
          user_key?: string
        }
        Relationships: []
      }
      doctors: {
        Row: {
          created_at: string | null
          display_name: string | null
          email: string | null
          id: number
          user_key: string | null
        }
        Insert: {
          created_at?: string | null
          display_name?: string | null
          email?: string | null
          id?: number
          user_key?: string | null
        }
        Update: {
          created_at?: string | null
          display_name?: string | null
          email?: string | null
          id?: number
          user_key?: string | null
        }
        Relationships: []
      }
      med_events: {
        Row: {
          created_at: string | null
          event_time: string
          event_type: string
          id: number
          medication_id: number
          metadata: Json | null
          source: string | null
          user_key: string
        }
        Insert: {
          created_at?: string | null
          event_time?: string
          event_type: string
          id?: number
          medication_id: number
          metadata?: Json | null
          source?: string | null
          user_key: string
        }
        Update: {
          created_at?: string | null
          event_time?: string
          event_type?: string
          id?: number
          medication_id?: number
          metadata?: Json | null
          source?: string | null
          user_key?: string
        }
        Relationships: [
          {
            foreignKeyName: "med_events_medication_id_fk"
            columns: ["medication_id"]
            isOneToOne: false
            referencedRelation: "medications"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "med_events_medication_id_fkey"
            columns: ["medication_id"]
            isOneToOne: false
            referencedRelation: "medications"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "med_events_user_key_fkey"
            columns: ["user_key"]
            isOneToOne: false
            referencedRelation: "users"
            referencedColumns: ["user_key"]
          },
        ]
      }
      medications: {
        Row: {
          added_by_role: string | null
          added_by_user_key: string | null
          created_at: string | null
          drug_name: string | null
          frequency_text: string | null
          id: number
          instruction: string | null
          is_active: boolean | null
          label_name: string | null
          medication_key: string | null
          qty_text: string | null
          refills_text: string | null
          route: string | null
          strength: string | null
          updated_at: string | null
          user_key: string
        }
        Insert: {
          added_by_role?: string | null
          added_by_user_key?: string | null
          created_at?: string | null
          drug_name?: string | null
          frequency_text?: string | null
          id?: number
          instruction?: string | null
          is_active?: boolean | null
          label_name?: string | null
          medication_key?: string | null
          qty_text?: string | null
          refills_text?: string | null
          route?: string | null
          strength?: string | null
          updated_at?: string | null
          user_key: string
        }
        Update: {
          added_by_role?: string | null
          added_by_user_key?: string | null
          created_at?: string | null
          drug_name?: string | null
          frequency_text?: string | null
          id?: number
          instruction?: string | null
          is_active?: boolean | null
          label_name?: string | null
          medication_key?: string | null
          qty_text?: string | null
          refills_text?: string | null
          route?: string | null
          strength?: string | null
          updated_at?: string | null
          user_key?: string
        }
        Relationships: [
          {
            foreignKeyName: "medications_user_key_fkey"
            columns: ["user_key"]
            isOneToOne: false
            referencedRelation: "users"
            referencedColumns: ["user_key"]
          },
        ]
      }
      user_profiles: {
        Row: {
          avatar_url: string | null
          birth_date: string | null
          created_at: string | null
          gender: string | null
          id: number
          nickname: string | null
          phone_number: string | null
          updated_at: string | null
          user_key: string
        }
        Insert: {
          avatar_url?: string | null
          birth_date?: string | null
          created_at?: string | null
          gender?: string | null
          id?: number
          nickname?: string | null
          phone_number?: string | null
          updated_at?: string | null
          user_key: string
        }
        Update: {
          avatar_url?: string | null
          birth_date?: string | null
          created_at?: string | null
          gender?: string | null
          id?: number
          nickname?: string | null
          phone_number?: string | null
          updated_at?: string | null
          user_key?: string
        }
        Relationships: [
          {
            foreignKeyName: "user_profiles_user_key_fkey"
            columns: ["user_key"]
            isOneToOne: true
            referencedRelation: "users"
            referencedColumns: ["user_key"]
          },
        ]
      }
      user_settings: {
        Row: {
          confirmation_window_minutes: number | null
          created_at: string | null
          id: number
          updated_at: string | null
          use_rfid_confirmation: boolean | null
          user_key: string
        }
        Insert: {
          confirmation_window_minutes?: number | null
          created_at?: string | null
          id?: number
          updated_at?: string | null
          use_rfid_confirmation?: boolean | null
          user_key: string
        }
        Update: {
          confirmation_window_minutes?: number | null
          created_at?: string | null
          id?: number
          updated_at?: string | null
          use_rfid_confirmation?: boolean | null
          user_key?: string
        }
        Relationships: [
          {
            foreignKeyName: "user_settings_user_key_fkey"
            columns: ["user_key"]
            isOneToOne: true
            referencedRelation: "users"
            referencedColumns: ["user_key"]
          },
        ]
      }
      users: {
        Row: {
          account_status: string
          approved_at: string | null
          approved_by_user_key: string | null
          assigned_doctor_user_key: string | null
          created_at: string | null
          display_name: string | null
          email: string | null
          first_name: string | null
          id: number
          last_name: string | null
          preferred_doctor_user_key: string | null
          role: string
          updated_at: string | null
          user_key: string
          username: string | null
        }
        Insert: {
          account_status?: string
          approved_at?: string | null
          approved_by_user_key?: string | null
          assigned_doctor_user_key?: string | null
          created_at?: string | null
          display_name?: string | null
          email?: string | null
          first_name?: string | null
          id?: number
          last_name?: string | null
          preferred_doctor_user_key?: string | null
          role?: string
          updated_at?: string | null
          user_key: string
          username?: string | null
        }
        Update: {
          account_status?: string
          approved_at?: string | null
          approved_by_user_key?: string | null
          assigned_doctor_user_key?: string | null
          created_at?: string | null
          display_name?: string | null
          email?: string | null
          first_name?: string | null
          id?: number
          last_name?: string | null
          preferred_doctor_user_key?: string | null
          role?: string
          updated_at?: string | null
          user_key?: string
          username?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "users_approved_by_user_key_fkey"
            columns: ["approved_by_user_key"]
            isOneToOne: false
            referencedRelation: "users"
            referencedColumns: ["user_key"]
          },
          {
            foreignKeyName: "users_assigned_doctor_user_key_fkey"
            columns: ["assigned_doctor_user_key"]
            isOneToOne: false
            referencedRelation: "users"
            referencedColumns: ["user_key"]
          },
          {
            foreignKeyName: "users_preferred_doctor_user_key_fkey"
            columns: ["preferred_doctor_user_key"]
            isOneToOne: false
            referencedRelation: "users"
            referencedColumns: ["user_key"]
          },
        ]
      }
    }
    Views: {
      [_ in never]: never
    }
    Functions: {
      [_ in never]: never
    }
    Enums: {
      event_source:
        | "manual"
        | "rfid"
        | "notification"
        | "schedule"
        | "nfc"
        | "app"
      med_event_type:
        | "taken"
        | "missed"
        | "skipped"
        | "reminder"
        | "refill"
        | "created"
        | "updated"
    }
    CompositeTypes: {
      [_ in never]: never
    }
  }
}

type DatabaseWithoutInternals = Omit<Database, "__InternalSupabase">

type DefaultSchema = DatabaseWithoutInternals[Extract<keyof Database, "public">]

export type Tables<
  DefaultSchemaTableNameOrOptions extends
    | keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
        DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])
    : never = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
      DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])[TableName] extends {
      Row: infer R
    }
    ? R
    : never
  : DefaultSchemaTableNameOrOptions extends keyof (DefaultSchema["Tables"] &
        DefaultSchema["Views"])
    ? (DefaultSchema["Tables"] &
        DefaultSchema["Views"])[DefaultSchemaTableNameOrOptions] extends {
        Row: infer R
      }
      ? R
      : never
    : never

export type TablesInsert<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Insert: infer I
    }
    ? I
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Insert: infer I
      }
      ? I
      : never
    : never

export type TablesUpdate<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Update: infer U
    }
    ? U
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Update: infer U
      }
      ? U
      : never
    : never

export type Enums<
  DefaultSchemaEnumNameOrOptions extends
    | keyof DefaultSchema["Enums"]
    | { schema: keyof DatabaseWithoutInternals },
  EnumName extends DefaultSchemaEnumNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"]
    : never = never,
> = DefaultSchemaEnumNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"][EnumName]
  : DefaultSchemaEnumNameOrOptions extends keyof DefaultSchema["Enums"]
    ? DefaultSchema["Enums"][DefaultSchemaEnumNameOrOptions]
    : never

export type CompositeTypes<
  PublicCompositeTypeNameOrOptions extends
    | keyof DefaultSchema["CompositeTypes"]
    | { schema: keyof DatabaseWithoutInternals },
  CompositeTypeName extends PublicCompositeTypeNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"]
    : never = never,
> = PublicCompositeTypeNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"][CompositeTypeName]
  : PublicCompositeTypeNameOrOptions extends keyof DefaultSchema["CompositeTypes"]
    ? DefaultSchema["CompositeTypes"][PublicCompositeTypeNameOrOptions]
    : never

export const Constants = {
  public: {
    Enums: {
      event_source: [
        "manual",
        "rfid",
        "notification",
        "schedule",
        "nfc",
        "app",
      ],
      med_event_type: [
        "taken",
        "missed",
        "skipped",
        "reminder",
        "refill",
        "created",
        "updated",
      ],
    },
  },
} as const
