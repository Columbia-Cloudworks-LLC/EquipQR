export type Json =
  | string
  | number
  | boolean
  | null
  | { [key: string]: Json | undefined }
  | Json[]

export type Database = {
  graphql_public: {
    Tables: {
      [_ in never]: never
    }
    Views: {
      [_ in never]: never
    }
    Functions: {
      graphql: {
        Args: {
          extensions?: Json
          operationName?: string
          query?: string
          variables?: Json
        }
        Returns: Json
      }
    }
    Enums: {
      [_ in never]: never
    }
    CompositeTypes: {
      [_ in never]: never
    }
  }
  pgmq_public: {
    Tables: {
      [_ in never]: never
    }
    Views: {
      [_ in never]: never
    }
    Functions: {
      archive: {
        Args: { message_id: number; queue_name: string }
        Returns: boolean
      }
      delete: {
        Args: { message_id: number; queue_name: string }
        Returns: boolean
      }
      pop: {
        Args: { queue_name: string }
        Returns: {
          enqueued_at: string
          headers: Json
          message: Json
          msg_id: number
          read_ct: number
          vt: string
        }[]
      }
      read: {
        Args: { n: number; queue_name: string; sleep_seconds: number }
        Returns: {
          enqueued_at: string
          headers: Json
          message: Json
          msg_id: number
          read_ct: number
          vt: string
        }[]
      }
      send: {
        Args: { message: Json; queue_name: string; sleep_seconds?: number }
        Returns: number[]
      }
    }
    Enums: {
      [_ in never]: never
    }
    CompositeTypes: {
      [_ in never]: never
    }
  }
  public: {
    Tables: {
      audit_log: {
        Row: {
          action: string
          actor_email: string | null
          actor_id: string | null
          actor_name: string
          changes: Json
          created_at: string
          entity_id: string
          entity_name: string | null
          entity_type: string
          id: string
          metadata: Json | null
          organization_id: string | null
        }
        Insert: {
          action: string
          actor_email?: string | null
          actor_id?: string | null
          actor_name?: string
          changes?: Json
          created_at?: string
          entity_id: string
          entity_name?: string | null
          entity_type: string
          id?: string
          metadata?: Json | null
          organization_id?: string | null
        }
        Update: {
          action?: string
          actor_email?: string | null
          actor_id?: string | null
          actor_name?: string
          changes?: Json
          created_at?: string
          entity_id?: string
          entity_name?: string | null
          entity_type?: string
          id?: string
          metadata?: Json | null
          organization_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "audit_log_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
        ]
      }
      customer_contacts: {
        Row: {
          created_at: string
          customer_id: string
          role: string
          user_id: string
        }
        Insert: {
          created_at?: string
          customer_id: string
          role: string
          user_id: string
        }
        Update: {
          created_at?: string
          customer_id?: string
          role?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "customer_contacts_customer_id_fkey"
            columns: ["customer_id"]
            isOneToOne: false
            referencedRelation: "customers"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "customer_contacts_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "customer_contacts_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "user_entitlements"
            referencedColumns: ["user_id"]
          },
        ]
      }
      customer_sites: {
        Row: {
          address: Json | null
          created_at: string
          customer_id: string
          id: string
          name: string | null
        }
        Insert: {
          address?: Json | null
          created_at?: string
          customer_id: string
          id?: string
          name?: string | null
        }
        Update: {
          address?: Json | null
          created_at?: string
          customer_id?: string
          id?: string
          name?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "customer_sites_customer_id_fkey"
            columns: ["customer_id"]
            isOneToOne: false
            referencedRelation: "customers"
            referencedColumns: ["id"]
          },
        ]
      }
      customers: {
        Row: {
          account_owner_id: string | null
          billing_address: Json | null
          created_at: string
          email: string | null
          id: string
          is_tax_exempt: boolean | null
          name: string
          notes: string | null
          organization_id: string
          phone: string | null
          quickbooks_customer_id: string | null
          quickbooks_display_name: string | null
          quickbooks_synced_at: string | null
          quickbooks_tax_status_synced_at: string | null
          shipping_address: Json | null
          status: string
          updated_at: string | null
        }
        Insert: {
          account_owner_id?: string | null
          billing_address?: Json | null
          created_at?: string
          email?: string | null
          id?: string
          is_tax_exempt?: boolean | null
          name: string
          notes?: string | null
          organization_id: string
          phone?: string | null
          quickbooks_customer_id?: string | null
          quickbooks_display_name?: string | null
          quickbooks_synced_at?: string | null
          quickbooks_tax_status_synced_at?: string | null
          shipping_address?: Json | null
          status?: string
          updated_at?: string | null
        }
        Update: {
          account_owner_id?: string | null
          billing_address?: Json | null
          created_at?: string
          email?: string | null
          id?: string
          is_tax_exempt?: boolean | null
          name?: string
          notes?: string | null
          organization_id?: string
          phone?: string | null
          quickbooks_customer_id?: string | null
          quickbooks_display_name?: string | null
          quickbooks_synced_at?: string | null
          quickbooks_tax_status_synced_at?: string | null
          shipping_address?: Json | null
          status?: string
          updated_at?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "customers_account_owner_id_fkey"
            columns: ["account_owner_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "customers_account_owner_id_fkey"
            columns: ["account_owner_id"]
            isOneToOne: false
            referencedRelation: "user_entitlements"
            referencedColumns: ["user_id"]
          },
          {
            foreignKeyName: "customers_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
        ]
      }
      dsr_request_events: {
        Row: {
          actor_email: string | null
          actor_id: string | null
          created_at: string
          details: Json | null
          dsr_request_id: string
          event_type: string
          id: string
          summary: string
        }
        Insert: {
          actor_email?: string | null
          actor_id?: string | null
          created_at?: string
          details?: Json | null
          dsr_request_id: string
          event_type: string
          id?: string
          summary: string
        }
        Update: {
          actor_email?: string | null
          actor_id?: string | null
          created_at?: string
          details?: Json | null
          dsr_request_id?: string
          event_type?: string
          id?: string
          summary?: string
        }
        Relationships: [
          {
            foreignKeyName: "dsr_request_events_dsr_request_id_fkey"
            columns: ["dsr_request_id"]
            isOneToOne: false
            referencedRelation: "dsr_requests"
            referencedColumns: ["id"]
          },
        ]
      }
      dsr_requests: {
        Row: {
          checklist_progress: Json
          completed_at: string | null
          completed_by: string | null
          created_at: string
          denial_reason: string | null
          details: string | null
          due_at: string
          export_artifacts: Json
          extended_due_at: string | null
          extension_reason: string | null
          id: string
          notes: string | null
          organization_id: string | null
          received_at: string
          request_type: string
          requester_email: string
          requester_name: string
          required_checklist_steps: string[]
          status: string
          updated_at: string
          user_id: string | null
          verification_method: string | null
          verified_at: string | null
          verified_by: string | null
        }
        Insert: {
          checklist_progress?: Json
          completed_at?: string | null
          completed_by?: string | null
          created_at?: string
          denial_reason?: string | null
          details?: string | null
          due_at?: string
          export_artifacts?: Json
          extended_due_at?: string | null
          extension_reason?: string | null
          id?: string
          notes?: string | null
          organization_id?: string | null
          received_at?: string
          request_type: string
          requester_email: string
          requester_name: string
          required_checklist_steps?: string[]
          status?: string
          updated_at?: string
          user_id?: string | null
          verification_method?: string | null
          verified_at?: string | null
          verified_by?: string | null
        }
        Update: {
          checklist_progress?: Json
          completed_at?: string | null
          completed_by?: string | null
          created_at?: string
          denial_reason?: string | null
          details?: string | null
          due_at?: string
          export_artifacts?: Json
          extended_due_at?: string | null
          extension_reason?: string | null
          id?: string
          notes?: string | null
          organization_id?: string | null
          received_at?: string
          request_type?: string
          requester_email?: string
          requester_name?: string
          required_checklist_steps?: string[]
          status?: string
          updated_at?: string
          user_id?: string | null
          verification_method?: string | null
          verified_at?: string | null
          verified_by?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "dsr_requests_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
        ]
      }
      equipment: {
        Row: {
          asset_classification:
            | Database["public"]["Enums"]["equipment_use"]
            | null
          assigned_location_city: string | null
          assigned_location_country: string | null
          assigned_location_lat: number | null
          assigned_location_lng: number | null
          assigned_location_state: string | null
          assigned_location_street: string | null
          created_at: string
          custom_attributes: Json | null
          customer_id: string | null
          default_pm_template_id: string | null
          equipment_kind: Database["public"]["Enums"]["equipment_kind"] | null
          id: string
          image_url: string | null
          import_id: string | null
          installation_date: string
          last_known_location: Json | null
          last_maintenance: string | null
          last_maintenance_work_order_id: string | null
          location: string
          manufacturer: string
          model: string
          name: string
          notes: string | null
          organization_id: string
          ownership_type:
            | Database["public"]["Enums"]["equipment_ownership"]
            | null
          serial_number: string
          service_released_at: string | null
          status: Database["public"]["Enums"]["equipment_status"]
          team_id: string | null
          updated_at: string
          use_team_location: boolean
          warranty_expiration: string | null
          working_hours: number | null
        }
        Insert: {
          asset_classification?:
            | Database["public"]["Enums"]["equipment_use"]
            | null
          assigned_location_city?: string | null
          assigned_location_country?: string | null
          assigned_location_lat?: number | null
          assigned_location_lng?: number | null
          assigned_location_state?: string | null
          assigned_location_street?: string | null
          created_at?: string
          custom_attributes?: Json | null
          customer_id?: string | null
          default_pm_template_id?: string | null
          equipment_kind?: Database["public"]["Enums"]["equipment_kind"] | null
          id?: string
          image_url?: string | null
          import_id?: string | null
          installation_date: string
          last_known_location?: Json | null
          last_maintenance?: string | null
          last_maintenance_work_order_id?: string | null
          location: string
          manufacturer: string
          model: string
          name: string
          notes?: string | null
          organization_id: string
          ownership_type?:
            | Database["public"]["Enums"]["equipment_ownership"]
            | null
          serial_number: string
          service_released_at?: string | null
          status?: Database["public"]["Enums"]["equipment_status"]
          team_id?: string | null
          updated_at?: string
          use_team_location?: boolean
          warranty_expiration?: string | null
          working_hours?: number | null
        }
        Update: {
          asset_classification?:
            | Database["public"]["Enums"]["equipment_use"]
            | null
          assigned_location_city?: string | null
          assigned_location_country?: string | null
          assigned_location_lat?: number | null
          assigned_location_lng?: number | null
          assigned_location_state?: string | null
          assigned_location_street?: string | null
          created_at?: string
          custom_attributes?: Json | null
          customer_id?: string | null
          default_pm_template_id?: string | null
          equipment_kind?: Database["public"]["Enums"]["equipment_kind"] | null
          id?: string
          image_url?: string | null
          import_id?: string | null
          installation_date?: string
          last_known_location?: Json | null
          last_maintenance?: string | null
          last_maintenance_work_order_id?: string | null
          location?: string
          manufacturer?: string
          model?: string
          name?: string
          notes?: string | null
          organization_id?: string
          ownership_type?:
            | Database["public"]["Enums"]["equipment_ownership"]
            | null
          serial_number?: string
          service_released_at?: string | null
          status?: Database["public"]["Enums"]["equipment_status"]
          team_id?: string | null
          updated_at?: string
          use_team_location?: boolean
          warranty_expiration?: string | null
          working_hours?: number | null
        }
        Relationships: [
          {
            foreignKeyName: "equipment_customer_id_fkey"
            columns: ["customer_id"]
            isOneToOne: false
            referencedRelation: "customers"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "equipment_default_pm_template_id_fkey"
            columns: ["default_pm_template_id"]
            isOneToOne: false
            referencedRelation: "pm_checklist_templates"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "equipment_default_pm_template_id_fkey"
            columns: ["default_pm_template_id"]
            isOneToOne: false
            referencedRelation: "pm_templates_check"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "equipment_last_maintenance_work_order_id_fkey"
            columns: ["last_maintenance_work_order_id"]
            isOneToOne: false
            referencedRelation: "work_orders"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "equipment_last_maintenance_work_order_id_fkey"
            columns: ["last_maintenance_work_order_id"]
            isOneToOne: false
            referencedRelation: "work_orders_needing_follow_up"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "equipment_last_maintenance_work_order_id_fkey"
            columns: ["last_maintenance_work_order_id"]
            isOneToOne: false
            referencedRelation: "work_orders_needing_planning"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "equipment_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "equipment_team_id_fkey"
            columns: ["team_id"]
            isOneToOne: false
            referencedRelation: "teams"
            referencedColumns: ["id"]
          },
        ]
      }
      equipment_classification_history: {
        Row: {
          asset_classification:
            | Database["public"]["Enums"]["equipment_use"]
            | null
          changed_at: string
          changed_by: string | null
          equipment_id: string
          equipment_kind: Database["public"]["Enums"]["equipment_kind"] | null
          id: number
          organization_id: string
          ownership_type:
            | Database["public"]["Enums"]["equipment_ownership"]
            | null
        }
        Insert: {
          asset_classification?:
            | Database["public"]["Enums"]["equipment_use"]
            | null
          changed_at?: string
          changed_by?: string | null
          equipment_id: string
          equipment_kind?: Database["public"]["Enums"]["equipment_kind"] | null
          id?: never
          organization_id: string
          ownership_type?:
            | Database["public"]["Enums"]["equipment_ownership"]
            | null
        }
        Update: {
          asset_classification?:
            | Database["public"]["Enums"]["equipment_use"]
            | null
          changed_at?: string
          changed_by?: string | null
          equipment_id?: string
          equipment_kind?: Database["public"]["Enums"]["equipment_kind"] | null
          id?: never
          organization_id?: string
          ownership_type?:
            | Database["public"]["Enums"]["equipment_ownership"]
            | null
        }
        Relationships: [
          {
            foreignKeyName: "equipment_classification_history_equipment_id_fkey"
            columns: ["equipment_id"]
            isOneToOne: false
            referencedRelation: "equipment"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "equipment_classification_history_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
        ]
      }
      equipment_import_limits: {
        Row: {
          actor_id: string
          byte_count: number
          cell_count: number
          created_at: string
          import_id: string
          next_chunk: number
          organization_id: string
          row_count: number
          team_id: string | null
        }
        Insert: {
          actor_id: string
          byte_count?: number
          cell_count?: number
          created_at?: string
          import_id: string
          next_chunk?: number
          organization_id: string
          row_count?: number
          team_id?: string | null
        }
        Update: {
          actor_id?: string
          byte_count?: number
          cell_count?: number
          created_at?: string
          import_id?: string
          next_chunk?: number
          organization_id?: string
          row_count?: number
          team_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "equipment_import_limits_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
        ]
      }
      equipment_location_history: {
        Row: {
          address_city: string | null
          address_country: string | null
          address_state: string | null
          address_street: string | null
          changed_by: string | null
          changed_by_name: string | null
          created_at: string
          equipment_id: string
          formatted_address: string | null
          id: string
          latitude: number | null
          longitude: number | null
          metadata: Json | null
          source: string
        }
        Insert: {
          address_city?: string | null
          address_country?: string | null
          address_state?: string | null
          address_street?: string | null
          changed_by?: string | null
          changed_by_name?: string | null
          created_at?: string
          equipment_id: string
          formatted_address?: string | null
          id?: string
          latitude?: number | null
          longitude?: number | null
          metadata?: Json | null
          source: string
        }
        Update: {
          address_city?: string | null
          address_country?: string | null
          address_state?: string | null
          address_street?: string | null
          changed_by?: string | null
          changed_by_name?: string | null
          created_at?: string
          equipment_id?: string
          formatted_address?: string | null
          id?: string
          latitude?: number | null
          longitude?: number | null
          metadata?: Json | null
          source?: string
        }
        Relationships: [
          {
            foreignKeyName: "equipment_location_history_equipment_id_fkey"
            columns: ["equipment_id"]
            isOneToOne: false
            referencedRelation: "equipment"
            referencedColumns: ["id"]
          },
        ]
      }
      equipment_note_images: {
        Row: {
          created_at: string
          description: string | null
          equipment_note_id: string
          file_name: string
          file_size: number | null
          file_url: string
          id: string
          mime_type: string | null
          uploaded_by: string
          uploaded_by_name: string | null
        }
        Insert: {
          created_at?: string
          description?: string | null
          equipment_note_id: string
          file_name: string
          file_size?: number | null
          file_url: string
          id?: string
          mime_type?: string | null
          uploaded_by: string
          uploaded_by_name?: string | null
        }
        Update: {
          created_at?: string
          description?: string | null
          equipment_note_id?: string
          file_name?: string
          file_size?: number | null
          file_url?: string
          id?: string
          mime_type?: string | null
          uploaded_by?: string
          uploaded_by_name?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "equipment_note_images_equipment_note_id_fkey"
            columns: ["equipment_note_id"]
            isOneToOne: false
            referencedRelation: "equipment_notes"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "equipment_note_images_uploaded_by_fkey"
            columns: ["uploaded_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "equipment_note_images_uploaded_by_fkey"
            columns: ["uploaded_by"]
            isOneToOne: false
            referencedRelation: "user_entitlements"
            referencedColumns: ["user_id"]
          },
        ]
      }
      equipment_notes: {
        Row: {
          author_id: string | null
          author_name: string | null
          content: string
          created_at: string
          equipment_id: string
          hours_worked: number | null
          id: string
          is_private: boolean
          last_modified_at: string | null
          last_modified_by: string | null
          machine_hours: number | null
          organization_id: string
          updated_at: string
        }
        Insert: {
          author_id?: string | null
          author_name?: string | null
          content: string
          created_at?: string
          equipment_id: string
          hours_worked?: number | null
          id?: string
          is_private?: boolean
          last_modified_at?: string | null
          last_modified_by?: string | null
          machine_hours?: number | null
          organization_id: string
          updated_at?: string
        }
        Update: {
          author_id?: string | null
          author_name?: string | null
          content?: string
          created_at?: string
          equipment_id?: string
          hours_worked?: number | null
          id?: string
          is_private?: boolean
          last_modified_at?: string | null
          last_modified_by?: string | null
          machine_hours?: number | null
          organization_id?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "equipment_notes_author_id_fkey"
            columns: ["author_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "equipment_notes_author_id_fkey"
            columns: ["author_id"]
            isOneToOne: false
            referencedRelation: "user_entitlements"
            referencedColumns: ["user_id"]
          },
          {
            foreignKeyName: "equipment_notes_equipment_id_fkey"
            columns: ["equipment_id", "organization_id"]
            isOneToOne: false
            referencedRelation: "equipment"
            referencedColumns: ["id", "organization_id"]
          },
          {
            foreignKeyName: "equipment_notes_last_modified_by_fkey"
            columns: ["last_modified_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "equipment_notes_last_modified_by_fkey"
            columns: ["last_modified_by"]
            isOneToOne: false
            referencedRelation: "user_entitlements"
            referencedColumns: ["user_id"]
          },
          {
            foreignKeyName: "equipment_notes_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
        ]
      }
      equipment_operator_checkin_settings: {
        Row: {
          created_at: string
          enabled: boolean
          equipment_id: string
          id: string
          organization_id: string
          public_token_hash: string
          template_id: string
          token_rotated_at: string
          token_rotated_by: string | null
          updated_at: string
        }
        Insert: {
          created_at?: string
          enabled?: boolean
          equipment_id: string
          id?: string
          organization_id: string
          public_token_hash: string
          template_id: string
          token_rotated_at?: string
          token_rotated_by?: string | null
          updated_at?: string
        }
        Update: {
          created_at?: string
          enabled?: boolean
          equipment_id?: string
          id?: string
          organization_id?: string
          public_token_hash?: string
          template_id?: string
          token_rotated_at?: string
          token_rotated_by?: string | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "equipment_operator_checkin_settings_equipment_org_fkey"
            columns: ["equipment_id", "organization_id"]
            isOneToOne: false
            referencedRelation: "equipment"
            referencedColumns: ["id", "organization_id"]
          },
          {
            foreignKeyName: "equipment_operator_checkin_settings_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "equipment_operator_checkin_settings_template_org_fkey"
            columns: ["template_id", "organization_id"]
            isOneToOne: false
            referencedRelation: "operator_checklist_templates"
            referencedColumns: ["id", "organization_id"]
          },
          {
            foreignKeyName: "equipment_operator_checkin_settings_token_rotated_by_fkey"
            columns: ["token_rotated_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "equipment_operator_checkin_settings_token_rotated_by_fkey"
            columns: ["token_rotated_by"]
            isOneToOne: false
            referencedRelation: "user_entitlements"
            referencedColumns: ["user_id"]
          },
        ]
      }
      equipment_part_compatibility: {
        Row: {
          equipment_id: string
          inventory_item_id: string
        }
        Insert: {
          equipment_id: string
          inventory_item_id: string
        }
        Update: {
          equipment_id?: string
          inventory_item_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "equipment_part_compatibility_equipment_id_fkey"
            columns: ["equipment_id"]
            isOneToOne: false
            referencedRelation: "equipment"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "equipment_part_compatibility_inventory_item_id_fkey"
            columns: ["inventory_item_id"]
            isOneToOne: false
            referencedRelation: "inventory_items"
            referencedColumns: ["id"]
          },
        ]
      }
      equipment_status_history: {
        Row: {
          changed_at: string
          changed_by: string | null
          changed_by_name: string | null
          equipment_id: string
          id: string
          new_status: string
          old_status: string | null
        }
        Insert: {
          changed_at?: string
          changed_by?: string | null
          changed_by_name?: string | null
          equipment_id: string
          id?: string
          new_status: string
          old_status?: string | null
        }
        Update: {
          changed_at?: string
          changed_by?: string | null
          changed_by_name?: string | null
          equipment_id?: string
          id?: string
          new_status?: string
          old_status?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "equipment_status_history_changed_by_fkey"
            columns: ["changed_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "equipment_status_history_changed_by_fkey"
            columns: ["changed_by"]
            isOneToOne: false
            referencedRelation: "user_entitlements"
            referencedColumns: ["user_id"]
          },
          {
            foreignKeyName: "equipment_status_history_equipment_id_fkey"
            columns: ["equipment_id"]
            isOneToOne: false
            referencedRelation: "equipment"
            referencedColumns: ["id"]
          },
        ]
      }
      equipment_working_hours_history: {
        Row: {
          created_at: string
          equipment_id: string
          hours_added: number | null
          id: string
          new_hours: number
          notes: string | null
          old_hours: number | null
          update_source: string
          updated_by: string
          updated_by_name: string | null
          work_order_id: string | null
        }
        Insert: {
          created_at?: string
          equipment_id: string
          hours_added?: number | null
          id?: string
          new_hours: number
          notes?: string | null
          old_hours?: number | null
          update_source?: string
          updated_by: string
          updated_by_name?: string | null
          work_order_id?: string | null
        }
        Update: {
          created_at?: string
          equipment_id?: string
          hours_added?: number | null
          id?: string
          new_hours?: number
          notes?: string | null
          old_hours?: number | null
          update_source?: string
          updated_by?: string
          updated_by_name?: string | null
          work_order_id?: string | null
        }
        Relationships: []
      }
      evidence_notices: {
        Row: {
          organization_id: string
          subject: string
          subject_id: string
        }
        Insert: {
          organization_id: string
          subject: string
          subject_id: string
        }
        Update: {
          organization_id?: string
          subject?: string
          subject_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "evidence_notices_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
        ]
      }
      export_request_log: {
        Row: {
          completed_at: string | null
          delivery: string
          error_message: string | null
          id: string
          job_mode: string
          organization_id: string
          pgmq_msg_id: number | null
          report_type: string
          request_payload: Json
          requested_at: string
          result_storage_path: string | null
          result_url: string | null
          row_count: number
          started_at: string | null
          status: string
          support_grant_id: string | null
          user_id: string
        }
        Insert: {
          completed_at?: string | null
          delivery?: string
          error_message?: string | null
          id?: string
          job_mode?: string
          organization_id: string
          pgmq_msg_id?: number | null
          report_type: string
          request_payload?: Json
          requested_at?: string
          result_storage_path?: string | null
          result_url?: string | null
          row_count?: number
          started_at?: string | null
          status?: string
          support_grant_id?: string | null
          user_id: string
        }
        Update: {
          completed_at?: string | null
          delivery?: string
          error_message?: string | null
          id?: string
          job_mode?: string
          organization_id?: string
          pgmq_msg_id?: number | null
          report_type?: string
          request_payload?: Json
          requested_at?: string
          result_storage_path?: string | null
          result_url?: string | null
          row_count?: number
          started_at?: string | null
          status?: string
          support_grant_id?: string | null
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "export_request_log_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
        ]
      }
      external_customer_contacts: {
        Row: {
          created_at: string | null
          customer_id: string
          email: string | null
          id: string
          last_synced_at: string | null
          name: string
          notes: string | null
          phone: string | null
          role: string | null
          source: string
          source_external_id: string | null
          source_field: string | null
          source_payload: Json | null
          updated_at: string | null
        }
        Insert: {
          created_at?: string | null
          customer_id: string
          email?: string | null
          id?: string
          last_synced_at?: string | null
          name: string
          notes?: string | null
          phone?: string | null
          role?: string | null
          source?: string
          source_external_id?: string | null
          source_field?: string | null
          source_payload?: Json | null
          updated_at?: string | null
        }
        Update: {
          created_at?: string | null
          customer_id?: string
          email?: string | null
          id?: string
          last_synced_at?: string | null
          name?: string
          notes?: string | null
          phone?: string | null
          role?: string | null
          source?: string
          source_external_id?: string | null
          source_field?: string | null
          source_payload?: Json | null
          updated_at?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "external_customer_contacts_customer_id_fkey"
            columns: ["customer_id"]
            isOneToOne: false
            referencedRelation: "customers"
            referencedColumns: ["id"]
          },
        ]
      }
      geocoded_locations: {
        Row: {
          created_at: string
          formatted_address: string | null
          id: string
          input_text: string
          latitude: number
          longitude: number
          normalized_text: string
          organization_id: string
          updated_at: string
        }
        Insert: {
          created_at?: string
          formatted_address?: string | null
          id?: string
          input_text: string
          latitude: number
          longitude: number
          normalized_text: string
          organization_id: string
          updated_at?: string
        }
        Update: {
          created_at?: string
          formatted_address?: string | null
          id?: string
          input_text?: string
          latitude?: number
          longitude?: number
          normalized_text?: string
          organization_id?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "geocoded_locations_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
        ]
      }
      google_workspace_credentials: {
        Row: {
          access_token_expires_at: string
          connected_at: string
          connected_email: string | null
          created_at: string
          customer_id: string | null
          domain: string
          id: string
          organization_id: string
          refresh_token: string
          scopes: string | null
          updated_at: string
        }
        Insert: {
          access_token_expires_at: string
          connected_at?: string
          connected_email?: string | null
          created_at?: string
          customer_id?: string | null
          domain: string
          id?: string
          organization_id: string
          refresh_token: string
          scopes?: string | null
          updated_at?: string
        }
        Update: {
          access_token_expires_at?: string
          connected_at?: string
          connected_email?: string | null
          created_at?: string
          customer_id?: string | null
          domain?: string
          id?: string
          organization_id?: string
          refresh_token?: string
          scopes?: string | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "google_workspace_credentials_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
        ]
      }
      google_workspace_directory_users: {
        Row: {
          created_at: string
          family_name: string | null
          full_name: string | null
          given_name: string | null
          google_user_id: string
          id: string
          last_synced_at: string | null
          org_unit_path: string | null
          organization_id: string
          primary_email: string
          suspended: boolean
          updated_at: string
        }
        Insert: {
          created_at?: string
          family_name?: string | null
          full_name?: string | null
          given_name?: string | null
          google_user_id: string
          id?: string
          last_synced_at?: string | null
          org_unit_path?: string | null
          organization_id: string
          primary_email: string
          suspended?: boolean
          updated_at?: string
        }
        Update: {
          created_at?: string
          family_name?: string | null
          full_name?: string | null
          given_name?: string | null
          google_user_id?: string
          id?: string
          last_synced_at?: string | null
          org_unit_path?: string | null
          organization_id?: string
          primary_email?: string
          suspended?: boolean
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "google_workspace_directory_users_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
        ]
      }
      google_workspace_oauth_sessions: {
        Row: {
          created_at: string
          expires_at: string
          id: string
          nonce: string
          organization_id: string | null
          origin_url: string | null
          redirect_url: string | null
          session_token: string
          used_at: string | null
          user_id: string
        }
        Insert: {
          created_at?: string
          expires_at: string
          id?: string
          nonce: string
          organization_id?: string | null
          origin_url?: string | null
          redirect_url?: string | null
          session_token: string
          used_at?: string | null
          user_id: string
        }
        Update: {
          created_at?: string
          expires_at?: string
          id?: string
          nonce?: string
          organization_id?: string | null
          origin_url?: string | null
          redirect_url?: string | null
          session_token?: string
          used_at?: string | null
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "google_workspace_oauth_sessions_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
        ]
      }
      inventory_item_images: {
        Row: {
          created_at: string
          file_name: string
          file_size: number | null
          file_url: string
          id: string
          inventory_item_id: string
          mime_type: string | null
          organization_id: string
          uploaded_by: string | null
          uploaded_by_name: string | null
        }
        Insert: {
          created_at?: string
          file_name: string
          file_size?: number | null
          file_url: string
          id?: string
          inventory_item_id: string
          mime_type?: string | null
          organization_id: string
          uploaded_by?: string | null
          uploaded_by_name?: string | null
        }
        Update: {
          created_at?: string
          file_name?: string
          file_size?: number | null
          file_url?: string
          id?: string
          inventory_item_id?: string
          mime_type?: string | null
          organization_id?: string
          uploaded_by?: string | null
          uploaded_by_name?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "inventory_item_images_inventory_item_id_fkey"
            columns: ["inventory_item_id", "organization_id"]
            isOneToOne: false
            referencedRelation: "inventory_items"
            referencedColumns: ["id", "organization_id"]
          },
          {
            foreignKeyName: "inventory_item_images_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "inventory_item_images_uploaded_by_fkey"
            columns: ["uploaded_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "inventory_item_images_uploaded_by_fkey"
            columns: ["uploaded_by"]
            isOneToOne: false
            referencedRelation: "user_entitlements"
            referencedColumns: ["user_id"]
          },
        ]
      }
      inventory_items: {
        Row: {
          created_at: string
          created_by: string | null
          created_by_name: string | null
          default_unit_cost: number | null
          description: string | null
          external_id: string | null
          id: string
          image_url: string | null
          location: string | null
          location_address: string | null
          location_city: string | null
          location_country: string | null
          location_lat: number | null
          location_lng: number | null
          location_state: string | null
          low_stock_threshold: number
          name: string
          organization_id: string
          quantity_on_hand: number
          sku: string | null
          updated_at: string
        }
        Insert: {
          created_at?: string
          created_by?: string | null
          created_by_name?: string | null
          default_unit_cost?: number | null
          description?: string | null
          external_id?: string | null
          id?: string
          image_url?: string | null
          location?: string | null
          location_address?: string | null
          location_city?: string | null
          location_country?: string | null
          location_lat?: number | null
          location_lng?: number | null
          location_state?: string | null
          low_stock_threshold?: number
          name: string
          organization_id: string
          quantity_on_hand?: number
          sku?: string | null
          updated_at?: string
        }
        Update: {
          created_at?: string
          created_by?: string | null
          created_by_name?: string | null
          default_unit_cost?: number | null
          description?: string | null
          external_id?: string | null
          id?: string
          image_url?: string | null
          location?: string | null
          location_address?: string | null
          location_city?: string | null
          location_country?: string | null
          location_lat?: number | null
          location_lng?: number | null
          location_state?: string | null
          low_stock_threshold?: number
          name?: string
          organization_id?: string
          quantity_on_hand?: number
          sku?: string | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "inventory_items_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
        ]
      }
      inventory_transactions: {
        Row: {
          change_amount: number
          created_at: string
          id: string
          inventory_item_id: string
          new_quantity: number
          notes: string | null
          organization_id: string
          paper_source: string | null
          previous_quantity: number
          transaction_type: Database["public"]["Enums"]["inventory_transaction_type"]
          user_id: string | null
          user_name: string | null
          work_order_id: string | null
        }
        Insert: {
          change_amount: number
          created_at?: string
          id?: string
          inventory_item_id: string
          new_quantity: number
          notes?: string | null
          organization_id: string
          paper_source?: string | null
          previous_quantity: number
          transaction_type: Database["public"]["Enums"]["inventory_transaction_type"]
          user_id?: string | null
          user_name?: string | null
          work_order_id?: string | null
        }
        Update: {
          change_amount?: number
          created_at?: string
          id?: string
          inventory_item_id?: string
          new_quantity?: number
          notes?: string | null
          organization_id?: string
          paper_source?: string | null
          previous_quantity?: number
          transaction_type?: Database["public"]["Enums"]["inventory_transaction_type"]
          user_id?: string | null
          user_name?: string | null
          work_order_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "inventory_transactions_inventory_item_id_fkey"
            columns: ["inventory_item_id", "organization_id"]
            isOneToOne: false
            referencedRelation: "inventory_items"
            referencedColumns: ["id", "organization_id"]
          },
          {
            foreignKeyName: "inventory_transactions_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "inventory_transactions_work_order_id_fkey"
            columns: ["work_order_id"]
            isOneToOne: false
            referencedRelation: "work_orders"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "inventory_transactions_work_order_id_fkey"
            columns: ["work_order_id"]
            isOneToOne: false
            referencedRelation: "work_orders_needing_follow_up"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "inventory_transactions_work_order_id_fkey"
            columns: ["work_order_id"]
            isOneToOne: false
            referencedRelation: "work_orders_needing_planning"
            referencedColumns: ["id"]
          },
        ]
      }
      invitation_deliveries: {
        Row: {
          actor: string
          id: string
          invitation_id: string
          organization_id: string
          recipient: string
          revision: string
          sent_at: string | null
          started_at: string
        }
        Insert: {
          actor: string
          id?: string
          invitation_id: string
          organization_id: string
          recipient: string
          revision: string
          sent_at?: string | null
          started_at?: string
        }
        Update: {
          actor?: string
          id?: string
          invitation_id?: string
          organization_id?: string
          recipient?: string
          revision?: string
          sent_at?: string | null
          started_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "invitation_deliveries_invitation_id_fkey"
            columns: ["invitation_id"]
            isOneToOne: false
            referencedRelation: "organization_invitations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "invitation_deliveries_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
        ]
      }
      invitation_performance_logs: {
        Row: {
          created_at: string | null
          error_message: string | null
          execution_time_ms: number
          function_name: string
          id: string
          success: boolean
        }
        Insert: {
          created_at?: string | null
          error_message?: string | null
          execution_time_ms: number
          function_name: string
          id?: string
          success: boolean
        }
        Update: {
          created_at?: string | null
          error_message?: string | null
          execution_time_ms?: number
          function_name?: string
          id?: string
          success?: boolean
        }
        Relationships: []
      }
      member_removal_audit: {
        Row: {
          created_at: string | null
          id: string
          metadata: Json | null
          new_manager_id: string | null
          organization_id: string
          removal_reason: string | null
          removed_by: string
          removed_user_id: string
          removed_user_name: string
          removed_user_role: string
          teams_transferred: number | null
        }
        Insert: {
          created_at?: string | null
          id?: string
          metadata?: Json | null
          new_manager_id?: string | null
          organization_id: string
          removal_reason?: string | null
          removed_by: string
          removed_user_id: string
          removed_user_name: string
          removed_user_role: string
          teams_transferred?: number | null
        }
        Update: {
          created_at?: string | null
          id?: string
          metadata?: Json | null
          new_manager_id?: string | null
          organization_id?: string
          removal_reason?: string | null
          removed_by?: string
          removed_user_id?: string
          removed_user_name?: string
          removed_user_role?: string
          teams_transferred?: number | null
        }
        Relationships: []
      }
      mutation_receipts: {
        Row: {
          actor_id: string
          created_at: string
          fingerprint: string
          kind: string
          request_key: string
          result: Json
          scope_id: string
        }
        Insert: {
          actor_id: string
          created_at?: string
          fingerprint: string
          kind: string
          request_key: string
          result?: Json
          scope_id: string
        }
        Update: {
          actor_id?: string
          created_at?: string
          fingerprint?: string
          kind?: string
          request_key?: string
          result?: Json
          scope_id?: string
        }
        Relationships: []
      }
      notes: {
        Row: {
          author_id: string
          author_name: string | null
          content: string
          created_at: string
          equipment_id: string
          id: string
          is_private: boolean
          updated_at: string
        }
        Insert: {
          author_id: string
          author_name?: string | null
          content: string
          created_at?: string
          equipment_id: string
          id?: string
          is_private?: boolean
          updated_at?: string
        }
        Update: {
          author_id?: string
          author_name?: string | null
          content?: string
          created_at?: string
          equipment_id?: string
          id?: string
          is_private?: boolean
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "notes_author_id_fkey"
            columns: ["author_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "notes_author_id_fkey"
            columns: ["author_id"]
            isOneToOne: false
            referencedRelation: "user_entitlements"
            referencedColumns: ["user_id"]
          },
          {
            foreignKeyName: "notes_equipment_id_fkey"
            columns: ["equipment_id"]
            isOneToOne: false
            referencedRelation: "equipment"
            referencedColumns: ["id"]
          },
        ]
      }
      notification_preferences: {
        Row: {
          created_at: string
          email_billing: boolean | null
          email_equipment_alerts: boolean | null
          email_invitations: boolean | null
          email_work_orders: boolean | null
          id: string
          push_notifications: boolean | null
          updated_at: string
          user_id: string
        }
        Insert: {
          created_at?: string
          email_billing?: boolean | null
          email_equipment_alerts?: boolean | null
          email_invitations?: boolean | null
          email_work_orders?: boolean | null
          id?: string
          push_notifications?: boolean | null
          updated_at?: string
          user_id: string
        }
        Update: {
          created_at?: string
          email_billing?: boolean | null
          email_equipment_alerts?: boolean | null
          email_invitations?: boolean | null
          email_work_orders?: boolean | null
          id?: string
          push_notifications?: boolean | null
          updated_at?: string
          user_id?: string
        }
        Relationships: []
      }
      notification_settings: {
        Row: {
          created_at: string
          enabled: boolean
          id: string
          organization_id: string
          statuses: Json
          team_id: string
          updated_at: string
          user_id: string
        }
        Insert: {
          created_at?: string
          enabled?: boolean
          id?: string
          organization_id: string
          statuses?: Json
          team_id: string
          updated_at?: string
          user_id: string
        }
        Update: {
          created_at?: string
          enabled?: boolean
          id?: string
          organization_id?: string
          statuses?: Json
          team_id?: string
          updated_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "notification_settings_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "notification_settings_team_id_fkey"
            columns: ["team_id"]
            isOneToOne: false
            referencedRelation: "teams"
            referencedColumns: ["id"]
          },
        ]
      }
      notifications: {
        Row: {
          created_at: string
          data: Json | null
          id: string
          is_global: boolean
          message: string
          organization_id: string
          read: boolean
          title: string
          type: string
          updated_at: string
          user_id: string
        }
        Insert: {
          created_at?: string
          data?: Json | null
          id?: string
          is_global?: boolean
          message: string
          organization_id: string
          read?: boolean
          title: string
          type: string
          updated_at?: string
          user_id: string
        }
        Update: {
          created_at?: string
          data?: Json | null
          id?: string
          is_global?: boolean
          message?: string
          organization_id?: string
          read?: boolean
          title?: string
          type?: string
          updated_at?: string
          user_id?: string
        }
        Relationships: []
      }
      operator_checkin_submissions: {
        Row: {
          answered_required_count: number
          checklist_answers: Json
          client_field_values: Json
          created_at: string
          equipment_field_values: Json
          equipment_id: string
          id: string
          is_complete: boolean
          operator_field_values: Json
          organization_id: string
          request_fingerprint: string | null
          required_item_count: number
          settings_id: string | null
          submitted_at: string
          template_id: string | null
          template_snapshot: Json
        }
        Insert: {
          answered_required_count?: number
          checklist_answers?: Json
          client_field_values?: Json
          created_at?: string
          equipment_field_values?: Json
          equipment_id: string
          id?: string
          is_complete?: boolean
          operator_field_values?: Json
          organization_id: string
          request_fingerprint?: string | null
          required_item_count?: number
          settings_id?: string | null
          submitted_at?: string
          template_id?: string | null
          template_snapshot?: Json
        }
        Update: {
          answered_required_count?: number
          checklist_answers?: Json
          client_field_values?: Json
          created_at?: string
          equipment_field_values?: Json
          equipment_id?: string
          id?: string
          is_complete?: boolean
          operator_field_values?: Json
          organization_id?: string
          request_fingerprint?: string | null
          required_item_count?: number
          settings_id?: string | null
          submitted_at?: string
          template_id?: string | null
          template_snapshot?: Json
        }
        Relationships: [
          {
            foreignKeyName: "operator_checkin_submissions_equipment_id_fkey"
            columns: ["equipment_id"]
            isOneToOne: false
            referencedRelation: "equipment"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "operator_checkin_submissions_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "operator_checkin_submissions_settings_id_fkey"
            columns: ["settings_id"]
            isOneToOne: false
            referencedRelation: "equipment_operator_checkin_settings"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "operator_checkin_submissions_template_organization_fkey"
            columns: ["template_id", "organization_id"]
            isOneToOne: false
            referencedRelation: "operator_checklist_templates"
            referencedColumns: ["id", "organization_id"]
          },
        ]
      }
      operator_checkin_token_secrets: {
        Row: {
          created_at: string
          organization_id: string
          raw_token: string
          settings_id: string
          updated_at: string
        }
        Insert: {
          created_at?: string
          organization_id: string
          raw_token: string
          settings_id: string
          updated_at?: string
        }
        Update: {
          created_at?: string
          organization_id?: string
          raw_token?: string
          settings_id?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "operator_checkin_token_secrets_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "operator_checkin_token_secrets_settings_id_fkey"
            columns: ["settings_id"]
            isOneToOne: true
            referencedRelation: "equipment_operator_checkin_settings"
            referencedColumns: ["id"]
          },
        ]
      }
      operator_checklist_templates: {
        Row: {
          created_at: string
          created_by: string
          description: string | null
          id: string
          is_active: boolean
          name: string
          organization_id: string
          template_data: Json
          updated_at: string
          updated_by: string | null
        }
        Insert: {
          created_at?: string
          created_by: string
          description?: string | null
          id?: string
          is_active?: boolean
          name: string
          organization_id: string
          template_data?: Json
          updated_at?: string
          updated_by?: string | null
        }
        Update: {
          created_at?: string
          created_by?: string
          description?: string | null
          id?: string
          is_active?: boolean
          name?: string
          organization_id?: string
          template_data?: Json
          updated_at?: string
          updated_by?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "operator_checklist_templates_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "operator_checklist_templates_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "user_entitlements"
            referencedColumns: ["user_id"]
          },
          {
            foreignKeyName: "operator_checklist_templates_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "operator_checklist_templates_updated_by_fkey"
            columns: ["updated_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "operator_checklist_templates_updated_by_fkey"
            columns: ["updated_by"]
            isOneToOne: false
            referencedRelation: "user_entitlements"
            referencedColumns: ["user_id"]
          },
        ]
      }
      organization_google_export_destinations: {
        Row: {
          configured_by: string | null
          created_at: string
          display_name: string
          document_type: string
          drive_id: string | null
          folder_by_equipment: boolean
          folder_by_team: boolean
          id: string
          organization_id: string
          parent_id: string
          selection_kind: string
          updated_at: string
          web_view_link: string | null
        }
        Insert: {
          configured_by?: string | null
          created_at?: string
          display_name: string
          document_type: string
          drive_id?: string | null
          folder_by_equipment?: boolean
          folder_by_team?: boolean
          id?: string
          organization_id: string
          parent_id: string
          selection_kind: string
          updated_at?: string
          web_view_link?: string | null
        }
        Update: {
          configured_by?: string | null
          created_at?: string
          display_name?: string
          document_type?: string
          drive_id?: string | null
          folder_by_equipment?: boolean
          folder_by_team?: boolean
          id?: string
          organization_id?: string
          parent_id?: string
          selection_kind?: string
          updated_at?: string
          web_view_link?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "organization_google_export_destinations_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
        ]
      }
      organization_invitations: {
        Row: {
          accepted_at: string | null
          accepted_by: string | null
          created_at: string
          declined_at: string | null
          email: string
          expired_at: string | null
          expires_at: string
          id: string
          invitation_token: string
          invited_by: string
          message: string | null
          offers_account_creation: boolean | null
          organization_id: string
          role: string
          slot_purchase_id: string | null
          slot_reserved: boolean | null
          status: string
          updated_at: string
        }
        Insert: {
          accepted_at?: string | null
          accepted_by?: string | null
          created_at?: string
          declined_at?: string | null
          email: string
          expired_at?: string | null
          expires_at?: string
          id?: string
          invitation_token?: string
          invited_by: string
          message?: string | null
          offers_account_creation?: boolean | null
          organization_id: string
          role: string
          slot_purchase_id?: string | null
          slot_reserved?: boolean | null
          status?: string
          updated_at?: string
        }
        Update: {
          accepted_at?: string | null
          accepted_by?: string | null
          created_at?: string
          declined_at?: string | null
          email?: string
          expired_at?: string | null
          expires_at?: string
          id?: string
          invitation_token?: string
          invited_by?: string
          message?: string | null
          offers_account_creation?: boolean | null
          organization_id?: string
          role?: string
          slot_purchase_id?: string | null
          slot_reserved?: boolean | null
          status?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "organization_invitations_accepted_by_fkey"
            columns: ["accepted_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "organization_invitations_accepted_by_fkey"
            columns: ["accepted_by"]
            isOneToOne: false
            referencedRelation: "user_entitlements"
            referencedColumns: ["user_id"]
          },
          {
            foreignKeyName: "organization_invitations_invited_by_fkey"
            columns: ["invited_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "organization_invitations_invited_by_fkey"
            columns: ["invited_by"]
            isOneToOne: false
            referencedRelation: "user_entitlements"
            referencedColumns: ["user_id"]
          },
          {
            foreignKeyName: "organization_invitations_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
        ]
      }
      organization_member_claims: {
        Row: {
          claimed_at: string | null
          claimed_user_id: string | null
          created_at: string
          created_by: string
          email: string
          id: string
          organization_id: string
          source: string
          status: string
        }
        Insert: {
          claimed_at?: string | null
          claimed_user_id?: string | null
          created_at?: string
          created_by: string
          email: string
          id?: string
          organization_id: string
          source?: string
          status?: string
        }
        Update: {
          claimed_at?: string | null
          claimed_user_id?: string | null
          created_at?: string
          created_by?: string
          email?: string
          id?: string
          organization_id?: string
          source?: string
          status?: string
        }
        Relationships: [
          {
            foreignKeyName: "organization_member_claims_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
        ]
      }
      organization_members: {
        Row: {
          access_source: string | null
          activated_slot_at: string | null
          can_manage_quickbooks: boolean
          id: string
          joined_date: string
          organization_id: string
          product_onboarding_completed_at: string | null
          role: string
          slot_purchase_id: string | null
          status: string
          support_grant_id: string | null
          user_id: string
        }
        Insert: {
          access_source?: string | null
          activated_slot_at?: string | null
          can_manage_quickbooks?: boolean
          id?: string
          joined_date?: string
          organization_id: string
          product_onboarding_completed_at?: string | null
          role?: string
          slot_purchase_id?: string | null
          status?: string
          support_grant_id?: string | null
          user_id: string
        }
        Update: {
          access_source?: string | null
          activated_slot_at?: string | null
          can_manage_quickbooks?: boolean
          id?: string
          joined_date?: string
          organization_id?: string
          product_onboarding_completed_at?: string | null
          role?: string
          slot_purchase_id?: string | null
          status?: string
          support_grant_id?: string | null
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "organization_members_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "organization_members_support_grant_id_fkey"
            columns: ["support_grant_id"]
            isOneToOne: false
            referencedRelation: "organization_support_grants"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "organization_members_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "organization_members_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "user_entitlements"
            referencedColumns: ["user_id"]
          },
        ]
      }
      organization_provisioned_members: {
        Row: {
          claimed_at: string | null
          claimed_role: string | null
          claimed_user_id: string | null
          created_at: string
          email: string
          id: string
          last_claim_error: string | null
          organization_id: string
          revoked_at: string | null
          revoked_by: string | null
          role: string
          staged_by: string | null
          status: string
          team_id: string | null
          team_role: Database["public"]["Enums"]["team_member_role"] | null
          updated_at: string
        }
        Insert: {
          claimed_at?: string | null
          claimed_role?: string | null
          claimed_user_id?: string | null
          created_at?: string
          email: string
          id?: string
          last_claim_error?: string | null
          organization_id: string
          revoked_at?: string | null
          revoked_by?: string | null
          role: string
          staged_by?: string | null
          status?: string
          team_id?: string | null
          team_role?: Database["public"]["Enums"]["team_member_role"] | null
          updated_at?: string
        }
        Update: {
          claimed_at?: string | null
          claimed_role?: string | null
          claimed_user_id?: string | null
          created_at?: string
          email?: string
          id?: string
          last_claim_error?: string | null
          organization_id?: string
          revoked_at?: string | null
          revoked_by?: string | null
          role?: string
          staged_by?: string | null
          status?: string
          team_id?: string | null
          team_role?: Database["public"]["Enums"]["team_member_role"] | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "organization_provisioned_members_claimed_user_id_fkey"
            columns: ["claimed_user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "organization_provisioned_members_claimed_user_id_fkey"
            columns: ["claimed_user_id"]
            isOneToOne: false
            referencedRelation: "user_entitlements"
            referencedColumns: ["user_id"]
          },
          {
            foreignKeyName: "organization_provisioned_members_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "organization_provisioned_members_revoked_by_fkey"
            columns: ["revoked_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "organization_provisioned_members_revoked_by_fkey"
            columns: ["revoked_by"]
            isOneToOne: false
            referencedRelation: "user_entitlements"
            referencedColumns: ["user_id"]
          },
          {
            foreignKeyName: "organization_provisioned_members_staged_by_fkey"
            columns: ["staged_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "organization_provisioned_members_staged_by_fkey"
            columns: ["staged_by"]
            isOneToOne: false
            referencedRelation: "user_entitlements"
            referencedColumns: ["user_id"]
          },
          {
            foreignKeyName: "organization_provisioned_members_team_id_fkey"
            columns: ["team_id"]
            isOneToOne: false
            referencedRelation: "teams"
            referencedColumns: ["id"]
          },
        ]
      }
      organization_role_grants_pending: {
        Row: {
          applied_at: string | null
          applied_user_id: string | null
          created_at: string
          created_by: string
          desired_role: string
          email: string
          id: string
          organization_id: string
          revoked_at: string | null
          status: string
        }
        Insert: {
          applied_at?: string | null
          applied_user_id?: string | null
          created_at?: string
          created_by: string
          desired_role?: string
          email: string
          id?: string
          organization_id: string
          revoked_at?: string | null
          status?: string
        }
        Update: {
          applied_at?: string | null
          applied_user_id?: string | null
          created_at?: string
          created_by?: string
          desired_role?: string
          email?: string
          id?: string
          organization_id?: string
          revoked_at?: string | null
          status?: string
        }
        Relationships: [
          {
            foreignKeyName: "organization_role_grants_pending_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
        ]
      }
      organization_support_grants: {
        Row: {
          created_at: string
          expires_at: string
          granted_at: string
          granted_by: string | null
          id: string
          organization_id: string
          revoked_at: string | null
          revoked_by: string | null
          source: string
          ticket_ref: string | null
          updated_at: string
        }
        Insert: {
          created_at?: string
          expires_at: string
          granted_at?: string
          granted_by?: string | null
          id?: string
          organization_id: string
          revoked_at?: string | null
          revoked_by?: string | null
          source: string
          ticket_ref?: string | null
          updated_at?: string
        }
        Update: {
          created_at?: string
          expires_at?: string
          granted_at?: string
          granted_by?: string | null
          id?: string
          organization_id?: string
          revoked_at?: string | null
          revoked_by?: string | null
          source?: string
          ticket_ref?: string | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "organization_support_grants_granted_by_fkey"
            columns: ["granted_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "organization_support_grants_granted_by_fkey"
            columns: ["granted_by"]
            isOneToOne: false
            referencedRelation: "user_entitlements"
            referencedColumns: ["user_id"]
          },
          {
            foreignKeyName: "organization_support_grants_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "organization_support_grants_revoked_by_fkey"
            columns: ["revoked_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "organization_support_grants_revoked_by_fkey"
            columns: ["revoked_by"]
            isOneToOne: false
            referencedRelation: "user_entitlements"
            referencedColumns: ["user_id"]
          },
        ]
      }
      organizations: {
        Row: {
          background_color: string | null
          billable_members: number | null
          billing_cycle: string | null
          claimed_at: string | null
          created_at: string
          customers_feature_enabled: boolean | null
          features: string[]
          fleet_map_enabled: boolean | null
          id: string
          inventory_default_location_address: string | null
          inventory_default_location_city: string | null
          inventory_default_location_country: string | null
          inventory_default_location_lat: number | null
          inventory_default_location_lng: number | null
          inventory_default_location_name: string | null
          inventory_default_location_state: string | null
          last_billing_calculation: string | null
          logo: string | null
          max_members: number
          member_count: number
          name: string
          next_billing_date: string | null
          note_author_edit_window_hours: number
          plan: Database["public"]["Enums"]["organization_plan"]
          provisioned_at: string | null
          provisioned_by: string | null
          provisioning_request_id: string | null
          scan_location_collection_enabled: boolean
          storage_used_mb: number | null
          updated_at: string
        }
        Insert: {
          background_color?: string | null
          billable_members?: number | null
          billing_cycle?: string | null
          claimed_at?: string | null
          created_at?: string
          customers_feature_enabled?: boolean | null
          features?: string[]
          fleet_map_enabled?: boolean | null
          id?: string
          inventory_default_location_address?: string | null
          inventory_default_location_city?: string | null
          inventory_default_location_country?: string | null
          inventory_default_location_lat?: number | null
          inventory_default_location_lng?: number | null
          inventory_default_location_name?: string | null
          inventory_default_location_state?: string | null
          last_billing_calculation?: string | null
          logo?: string | null
          max_members?: number
          member_count?: number
          name: string
          next_billing_date?: string | null
          note_author_edit_window_hours?: number
          plan?: Database["public"]["Enums"]["organization_plan"]
          provisioned_at?: string | null
          provisioned_by?: string | null
          provisioning_request_id?: string | null
          scan_location_collection_enabled?: boolean
          storage_used_mb?: number | null
          updated_at?: string
        }
        Update: {
          background_color?: string | null
          billable_members?: number | null
          billing_cycle?: string | null
          claimed_at?: string | null
          created_at?: string
          customers_feature_enabled?: boolean | null
          features?: string[]
          fleet_map_enabled?: boolean | null
          id?: string
          inventory_default_location_address?: string | null
          inventory_default_location_city?: string | null
          inventory_default_location_country?: string | null
          inventory_default_location_lat?: number | null
          inventory_default_location_lng?: number | null
          inventory_default_location_name?: string | null
          inventory_default_location_state?: string | null
          last_billing_calculation?: string | null
          logo?: string | null
          max_members?: number
          member_count?: number
          name?: string
          next_billing_date?: string | null
          note_author_edit_window_hours?: number
          plan?: Database["public"]["Enums"]["organization_plan"]
          provisioned_at?: string | null
          provisioned_by?: string | null
          provisioning_request_id?: string | null
          scan_location_collection_enabled?: boolean
          storage_used_mb?: number | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "organizations_provisioned_by_fkey"
            columns: ["provisioned_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "organizations_provisioned_by_fkey"
            columns: ["provisioned_by"]
            isOneToOne: false
            referencedRelation: "user_entitlements"
            referencedColumns: ["user_id"]
          },
        ]
      }
      ownership_transfer_requests: {
        Row: {
          completed_at: string | null
          created_at: string
          departing_owner_role: string | null
          expires_at: string
          from_user_id: string
          from_user_name: string
          id: string
          organization_id: string
          responded_at: string | null
          response_reason: string | null
          status: string
          to_user_id: string
          to_user_name: string
          transfer_reason: string | null
        }
        Insert: {
          completed_at?: string | null
          created_at?: string
          departing_owner_role?: string | null
          expires_at?: string
          from_user_id: string
          from_user_name: string
          id?: string
          organization_id: string
          responded_at?: string | null
          response_reason?: string | null
          status?: string
          to_user_id: string
          to_user_name: string
          transfer_reason?: string | null
        }
        Update: {
          completed_at?: string | null
          created_at?: string
          departing_owner_role?: string | null
          expires_at?: string
          from_user_id?: string
          from_user_name?: string
          id?: string
          organization_id?: string
          responded_at?: string | null
          response_reason?: string | null
          status?: string
          to_user_id?: string
          to_user_name?: string
          transfer_reason?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "ownership_transfer_requests_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
        ]
      }
      part_alternate_group_members: {
        Row: {
          created_at: string
          group_id: string
          id: string
          inventory_item_id: string | null
          is_primary: boolean
          notes: string | null
          part_identifier_id: string | null
        }
        Insert: {
          created_at?: string
          group_id: string
          id?: string
          inventory_item_id?: string | null
          is_primary?: boolean
          notes?: string | null
          part_identifier_id?: string | null
        }
        Update: {
          created_at?: string
          group_id?: string
          id?: string
          inventory_item_id?: string | null
          is_primary?: boolean
          notes?: string | null
          part_identifier_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "part_alternate_group_members_group_id_fkey"
            columns: ["group_id"]
            isOneToOne: false
            referencedRelation: "part_alternate_groups"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "part_alternate_group_members_inventory_item_id_fkey"
            columns: ["inventory_item_id"]
            isOneToOne: false
            referencedRelation: "inventory_items"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "part_alternate_group_members_part_identifier_id_fkey"
            columns: ["part_identifier_id"]
            isOneToOne: false
            referencedRelation: "part_identifiers"
            referencedColumns: ["id"]
          },
        ]
      }
      part_alternate_groups: {
        Row: {
          created_at: string
          created_by: string | null
          created_by_name: string | null
          description: string | null
          evidence_url: string | null
          id: string
          name: string
          notes: string | null
          organization_id: string
          replaces_primary: boolean
          status: Database["public"]["Enums"]["verification_status"]
          updated_at: string
          verified_at: string | null
          verified_by: string | null
          verified_by_name: string | null
        }
        Insert: {
          created_at?: string
          created_by?: string | null
          created_by_name?: string | null
          description?: string | null
          evidence_url?: string | null
          id?: string
          name: string
          notes?: string | null
          organization_id: string
          replaces_primary?: boolean
          status?: Database["public"]["Enums"]["verification_status"]
          updated_at?: string
          verified_at?: string | null
          verified_by?: string | null
          verified_by_name?: string | null
        }
        Update: {
          created_at?: string
          created_by?: string | null
          created_by_name?: string | null
          description?: string | null
          evidence_url?: string | null
          id?: string
          name?: string
          notes?: string | null
          organization_id?: string
          replaces_primary?: boolean
          status?: Database["public"]["Enums"]["verification_status"]
          updated_at?: string
          verified_at?: string | null
          verified_by?: string | null
          verified_by_name?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "part_alternate_groups_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
        ]
      }
      part_compatibility_rules: {
        Row: {
          created_at: string
          created_by: string | null
          evidence_url: string | null
          id: string
          inventory_item_id: string
          manufacturer: string
          manufacturer_norm: string
          match_type: Database["public"]["Enums"]["model_match_type"]
          model: string | null
          model_norm: string | null
          model_pattern_norm: string | null
          model_pattern_raw: string | null
          notes: string | null
          status: Database["public"]["Enums"]["verification_status"]
          updated_at: string
          verified_at: string | null
          verified_by: string | null
        }
        Insert: {
          created_at?: string
          created_by?: string | null
          evidence_url?: string | null
          id?: string
          inventory_item_id: string
          manufacturer: string
          manufacturer_norm: string
          match_type?: Database["public"]["Enums"]["model_match_type"]
          model?: string | null
          model_norm?: string | null
          model_pattern_norm?: string | null
          model_pattern_raw?: string | null
          notes?: string | null
          status?: Database["public"]["Enums"]["verification_status"]
          updated_at?: string
          verified_at?: string | null
          verified_by?: string | null
        }
        Update: {
          created_at?: string
          created_by?: string | null
          evidence_url?: string | null
          id?: string
          inventory_item_id?: string
          manufacturer?: string
          manufacturer_norm?: string
          match_type?: Database["public"]["Enums"]["model_match_type"]
          model?: string | null
          model_norm?: string | null
          model_pattern_norm?: string | null
          model_pattern_raw?: string | null
          notes?: string | null
          status?: Database["public"]["Enums"]["verification_status"]
          updated_at?: string
          verified_at?: string | null
          verified_by?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "part_compatibility_rules_inventory_item_id_fkey"
            columns: ["inventory_item_id"]
            isOneToOne: false
            referencedRelation: "inventory_items"
            referencedColumns: ["id"]
          },
        ]
      }
      part_identifiers: {
        Row: {
          created_at: string
          created_by: string | null
          created_by_name: string | null
          id: string
          identifier_type: Database["public"]["Enums"]["part_identifier_type"]
          inventory_item_id: string | null
          manufacturer: string | null
          norm_value: string
          notes: string | null
          organization_id: string
          raw_value: string
        }
        Insert: {
          created_at?: string
          created_by?: string | null
          created_by_name?: string | null
          id?: string
          identifier_type: Database["public"]["Enums"]["part_identifier_type"]
          inventory_item_id?: string | null
          manufacturer?: string | null
          norm_value: string
          notes?: string | null
          organization_id: string
          raw_value: string
        }
        Update: {
          created_at?: string
          created_by?: string | null
          created_by_name?: string | null
          id?: string
          identifier_type?: Database["public"]["Enums"]["part_identifier_type"]
          inventory_item_id?: string | null
          manufacturer?: string | null
          norm_value?: string
          notes?: string | null
          organization_id?: string
          raw_value?: string
        }
        Relationships: [
          {
            foreignKeyName: "part_identifiers_inventory_item_id_fkey"
            columns: ["inventory_item_id"]
            isOneToOne: false
            referencedRelation: "inventory_items"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "part_identifiers_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
        ]
      }
      parts_consumers: {
        Row: {
          assigned_at: string
          assigned_by: string | null
          organization_id: string
          user_id: string
        }
        Insert: {
          assigned_at?: string
          assigned_by?: string | null
          organization_id: string
          user_id: string
        }
        Update: {
          assigned_at?: string
          assigned_by?: string | null
          organization_id?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "parts_consumers_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
        ]
      }
      parts_managers: {
        Row: {
          assigned_at: string
          assigned_by: string | null
          organization_id: string
          user_id: string
        }
        Insert: {
          assigned_at?: string
          assigned_by?: string | null
          organization_id: string
          user_id: string
        }
        Update: {
          assigned_at?: string
          assigned_by?: string | null
          organization_id?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "parts_managers_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
        ]
      }
      pending_file_removals: {
        Row: {
          bucket: string
          path: string
          queued_at: string
        }
        Insert: {
          bucket: string
          path: string
          queued_at?: string
        }
        Update: {
          bucket?: string
          path?: string
          queued_at?: string
        }
        Relationships: []
      }
      personal_organizations: {
        Row: {
          created_at: string
          organization_id: string
          user_id: string
        }
        Insert: {
          created_at?: string
          organization_id: string
          user_id: string
        }
        Update: {
          created_at?: string
          organization_id?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "personal_organizations_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
        ]
      }
      pm_checklist_templates: {
        Row: {
          created_at: string
          created_by: string
          description: string | null
          id: string
          interval_type: string | null
          interval_value: number | null
          is_protected: boolean
          name: string
          organization_id: string | null
          template_data: Json
          updated_at: string
          updated_by: string | null
        }
        Insert: {
          created_at?: string
          created_by: string
          description?: string | null
          id?: string
          interval_type?: string | null
          interval_value?: number | null
          is_protected?: boolean
          name: string
          organization_id?: string | null
          template_data?: Json
          updated_at?: string
          updated_by?: string | null
        }
        Update: {
          created_at?: string
          created_by?: string
          description?: string | null
          id?: string
          interval_type?: string | null
          interval_value?: number | null
          is_protected?: boolean
          name?: string
          organization_id?: string | null
          template_data?: Json
          updated_at?: string
          updated_by?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "pm_checklist_templates_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "pm_checklist_templates_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "user_entitlements"
            referencedColumns: ["user_id"]
          },
          {
            foreignKeyName: "pm_checklist_templates_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "pm_checklist_templates_updated_by_fkey"
            columns: ["updated_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "pm_checklist_templates_updated_by_fkey"
            columns: ["updated_by"]
            isOneToOne: false
            referencedRelation: "user_entitlements"
            referencedColumns: ["user_id"]
          },
        ]
      }
      pm_interval_policies: {
        Row: {
          created_at: string
          created_by: string | null
          equipment_id: string | null
          id: string
          interval_type: string | null
          interval_value: number | null
          organization_id: string
          pm_template_id: string | null
          policy_slot: string
          schedule_mode: string
          scope_type: string
          team_id: string | null
          updated_at: string
          updated_by: string | null
        }
        Insert: {
          created_at?: string
          created_by?: string | null
          equipment_id?: string | null
          id?: string
          interval_type?: string | null
          interval_value?: number | null
          organization_id: string
          pm_template_id?: string | null
          policy_slot?: string
          schedule_mode: string
          scope_type: string
          team_id?: string | null
          updated_at?: string
          updated_by?: string | null
        }
        Update: {
          created_at?: string
          created_by?: string | null
          equipment_id?: string | null
          id?: string
          interval_type?: string | null
          interval_value?: number | null
          organization_id?: string
          pm_template_id?: string | null
          policy_slot?: string
          schedule_mode?: string
          scope_type?: string
          team_id?: string | null
          updated_at?: string
          updated_by?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "pm_interval_policies_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "pm_interval_policies_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "user_entitlements"
            referencedColumns: ["user_id"]
          },
          {
            foreignKeyName: "pm_interval_policies_equipment_id_fkey"
            columns: ["equipment_id"]
            isOneToOne: false
            referencedRelation: "equipment"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "pm_interval_policies_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "pm_interval_policies_pm_template_id_fkey"
            columns: ["pm_template_id"]
            isOneToOne: false
            referencedRelation: "pm_checklist_templates"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "pm_interval_policies_pm_template_id_fkey"
            columns: ["pm_template_id"]
            isOneToOne: false
            referencedRelation: "pm_templates_check"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "pm_interval_policies_team_id_fkey"
            columns: ["team_id"]
            isOneToOne: false
            referencedRelation: "teams"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "pm_interval_policies_updated_by_fkey"
            columns: ["updated_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "pm_interval_policies_updated_by_fkey"
            columns: ["updated_by"]
            isOneToOne: false
            referencedRelation: "user_entitlements"
            referencedColumns: ["user_id"]
          },
        ]
      }
      pm_status_history: {
        Row: {
          changed_at: string
          changed_by: string
          changed_by_name: string | null
          created_at: string
          id: string
          metadata: Json | null
          new_status: string
          old_status: string | null
          pm_id: string
          reason: string | null
        }
        Insert: {
          changed_at?: string
          changed_by: string
          changed_by_name?: string | null
          created_at?: string
          id?: string
          metadata?: Json | null
          new_status: string
          old_status?: string | null
          pm_id: string
          reason?: string | null
        }
        Update: {
          changed_at?: string
          changed_by?: string
          changed_by_name?: string | null
          created_at?: string
          id?: string
          metadata?: Json | null
          new_status?: string
          old_status?: string | null
          pm_id?: string
          reason?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "pm_status_history_changed_by_fkey"
            columns: ["changed_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "pm_status_history_changed_by_fkey"
            columns: ["changed_by"]
            isOneToOne: false
            referencedRelation: "user_entitlements"
            referencedColumns: ["user_id"]
          },
          {
            foreignKeyName: "pm_status_history_pm_id_fkey"
            columns: ["pm_id"]
            isOneToOne: false
            referencedRelation: "preventative_maintenance"
            referencedColumns: ["id"]
          },
        ]
      }
      pm_template_compatibility_rules: {
        Row: {
          created_at: string
          id: string
          manufacturer: string
          manufacturer_norm: string
          model: string | null
          model_norm: string | null
          organization_id: string
          pm_template_id: string
        }
        Insert: {
          created_at?: string
          id?: string
          manufacturer: string
          manufacturer_norm: string
          model?: string | null
          model_norm?: string | null
          organization_id: string
          pm_template_id: string
        }
        Update: {
          created_at?: string
          id?: string
          manufacturer?: string
          manufacturer_norm?: string
          model?: string | null
          model_norm?: string | null
          organization_id?: string
          pm_template_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "pm_template_compatibility_rules_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "pm_template_compatibility_rules_pm_template_id_fkey"
            columns: ["pm_template_id"]
            isOneToOne: false
            referencedRelation: "pm_checklist_templates"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "pm_template_compatibility_rules_pm_template_id_fkey"
            columns: ["pm_template_id"]
            isOneToOne: false
            referencedRelation: "pm_templates_check"
            referencedColumns: ["id"]
          },
        ]
      }
      preventative_maintenance: {
        Row: {
          checklist_data: Json
          completed_at: string | null
          completed_by: string | null
          completed_by_name: string | null
          created_at: string
          created_by: string
          created_by_name: string | null
          equipment_id: string
          equipment_working_hours_at_completion: number | null
          historical_completion_date: string | null
          historical_notes: string | null
          id: string
          is_historical: boolean
          notes: string | null
          organization_id: string
          status: string
          template_id: string | null
          updated_at: string
          work_order_id: string
        }
        Insert: {
          checklist_data?: Json
          completed_at?: string | null
          completed_by?: string | null
          completed_by_name?: string | null
          created_at?: string
          created_by: string
          created_by_name?: string | null
          equipment_id: string
          equipment_working_hours_at_completion?: number | null
          historical_completion_date?: string | null
          historical_notes?: string | null
          id?: string
          is_historical?: boolean
          notes?: string | null
          organization_id: string
          status?: string
          template_id?: string | null
          updated_at?: string
          work_order_id: string
        }
        Update: {
          checklist_data?: Json
          completed_at?: string | null
          completed_by?: string | null
          completed_by_name?: string | null
          created_at?: string
          created_by?: string
          created_by_name?: string | null
          equipment_id?: string
          equipment_working_hours_at_completion?: number | null
          historical_completion_date?: string | null
          historical_notes?: string | null
          id?: string
          is_historical?: boolean
          notes?: string | null
          organization_id?: string
          status?: string
          template_id?: string | null
          updated_at?: string
          work_order_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "fk_pm_equipment"
            columns: ["equipment_id", "organization_id"]
            isOneToOne: false
            referencedRelation: "equipment"
            referencedColumns: ["id", "organization_id"]
          },
          {
            foreignKeyName: "fk_pm_organization"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "fk_pm_work_order"
            columns: ["work_order_id", "organization_id"]
            isOneToOne: false
            referencedRelation: "work_orders"
            referencedColumns: ["id", "organization_id"]
          },
          {
            foreignKeyName: "fk_pm_work_order"
            columns: ["work_order_id", "organization_id"]
            isOneToOne: false
            referencedRelation: "work_orders_needing_follow_up"
            referencedColumns: ["id", "organization_id"]
          },
          {
            foreignKeyName: "fk_pm_work_order"
            columns: ["work_order_id", "organization_id"]
            isOneToOne: false
            referencedRelation: "work_orders_needing_planning"
            referencedColumns: ["id", "organization_id"]
          },
          {
            foreignKeyName: "preventative_maintenance_template_id_fkey"
            columns: ["template_id"]
            isOneToOne: false
            referencedRelation: "pm_checklist_templates"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "preventative_maintenance_template_id_fkey"
            columns: ["template_id"]
            isOneToOne: false
            referencedRelation: "pm_templates_check"
            referencedColumns: ["id"]
          },
        ]
      }
      profiles: {
        Row: {
          avatar_url: string | null
          created_at: string
          deleted_at: string | null
          deleted_reason: string | null
          email: string | null
          email_private: boolean | null
          id: string
          limit_sensitive_pi: boolean
          name: string
          updated_at: string
        }
        Insert: {
          avatar_url?: string | null
          created_at?: string
          deleted_at?: string | null
          deleted_reason?: string | null
          email?: string | null
          email_private?: boolean | null
          id: string
          limit_sensitive_pi?: boolean
          name: string
          updated_at?: string
        }
        Update: {
          avatar_url?: string | null
          created_at?: string
          deleted_at?: string | null
          deleted_reason?: string | null
          email?: string | null
          email_private?: boolean | null
          id?: string
          limit_sensitive_pi?: boolean
          name?: string
          updated_at?: string
        }
        Relationships: []
      }
      push_subscriptions: {
        Row: {
          auth: string
          created_at: string
          endpoint: string
          id: string
          p256dh: string
          updated_at: string
          user_agent: string | null
          user_id: string
        }
        Insert: {
          auth: string
          created_at?: string
          endpoint: string
          id?: string
          p256dh: string
          updated_at?: string
          user_agent?: string | null
          user_id: string
        }
        Update: {
          auth?: string
          created_at?: string
          endpoint?: string
          id?: string
          p256dh?: string
          updated_at?: string
          user_agent?: string | null
          user_id?: string
        }
        Relationships: []
      }
      quick_form_submissions: {
        Row: {
          client_context: Json
          created_at: string
          field_values: Json
          form_snapshot: Json
          id: string
          organization_id: string
          quick_form_id: string
          request_fingerprint: string | null
          submitted_at: string
        }
        Insert: {
          client_context?: Json
          created_at?: string
          field_values?: Json
          form_snapshot?: Json
          id?: string
          organization_id: string
          quick_form_id: string
          request_fingerprint?: string | null
          submitted_at?: string
        }
        Update: {
          client_context?: Json
          created_at?: string
          field_values?: Json
          form_snapshot?: Json
          id?: string
          organization_id?: string
          quick_form_id?: string
          request_fingerprint?: string | null
          submitted_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "quick_form_submissions_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "quick_form_submissions_quick_form_id_fkey"
            columns: ["quick_form_id"]
            isOneToOne: false
            referencedRelation: "quick_forms"
            referencedColumns: ["id"]
          },
        ]
      }
      quick_form_token_secrets: {
        Row: {
          created_at: string
          organization_id: string
          quick_form_id: string
          raw_token: string
          updated_at: string
        }
        Insert: {
          created_at?: string
          organization_id: string
          quick_form_id: string
          raw_token: string
          updated_at?: string
        }
        Update: {
          created_at?: string
          organization_id?: string
          quick_form_id?: string
          raw_token?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "quick_form_token_secrets_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "quick_form_token_secrets_quick_form_id_fkey"
            columns: ["quick_form_id"]
            isOneToOne: true
            referencedRelation: "quick_forms"
            referencedColumns: ["id"]
          },
        ]
      }
      quick_forms: {
        Row: {
          created_at: string
          created_by: string
          description: string | null
          form_data: Json
          id: string
          is_active: boolean
          name: string
          organization_id: string
          public_token_hash: string
          token_rotated_at: string
          token_rotated_by: string | null
          updated_at: string
          updated_by: string | null
        }
        Insert: {
          created_at?: string
          created_by: string
          description?: string | null
          form_data?: Json
          id?: string
          is_active?: boolean
          name: string
          organization_id: string
          public_token_hash: string
          token_rotated_at?: string
          token_rotated_by?: string | null
          updated_at?: string
          updated_by?: string | null
        }
        Update: {
          created_at?: string
          created_by?: string
          description?: string | null
          form_data?: Json
          id?: string
          is_active?: boolean
          name?: string
          organization_id?: string
          public_token_hash?: string
          token_rotated_at?: string
          token_rotated_by?: string | null
          updated_at?: string
          updated_by?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "quick_forms_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "quick_forms_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "user_entitlements"
            referencedColumns: ["user_id"]
          },
          {
            foreignKeyName: "quick_forms_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "quick_forms_token_rotated_by_fkey"
            columns: ["token_rotated_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "quick_forms_token_rotated_by_fkey"
            columns: ["token_rotated_by"]
            isOneToOne: false
            referencedRelation: "user_entitlements"
            referencedColumns: ["user_id"]
          },
          {
            foreignKeyName: "quick_forms_updated_by_fkey"
            columns: ["updated_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "quick_forms_updated_by_fkey"
            columns: ["updated_by"]
            isOneToOne: false
            referencedRelation: "user_entitlements"
            referencedColumns: ["user_id"]
          },
        ]
      }
      quickbooks_credentials: {
        Row: {
          access_token_expires_at: string
          claimed_until: string | null
          created_at: string
          id: string
          organization_id: string
          realm_id: string
          refresh_claim: string | null
          refresh_token_expires_at: string
          scopes: string
          secret_id: string
          token_type: string
          updated_at: string
        }
        Insert: {
          access_token_expires_at: string
          claimed_until?: string | null
          created_at?: string
          id?: string
          organization_id: string
          realm_id: string
          refresh_claim?: string | null
          refresh_token_expires_at: string
          scopes?: string
          secret_id: string
          token_type?: string
          updated_at?: string
        }
        Update: {
          access_token_expires_at?: string
          claimed_until?: string | null
          created_at?: string
          id?: string
          organization_id?: string
          realm_id?: string
          refresh_claim?: string | null
          refresh_token_expires_at?: string
          scopes?: string
          secret_id?: string
          token_type?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "quickbooks_credentials_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
        ]
      }
      quickbooks_export_logs: {
        Row: {
          created_at: string
          error_message: string | null
          exported_at: string | null
          id: string
          intuit_tid: string | null
          organization_id: string
          pdf_attachment_error: string | null
          pdf_attachment_intuit_tid: string | null
          pdf_attachment_status: string | null
          quickbooks_environment: string | null
          quickbooks_invoice_id: string | null
          quickbooks_invoice_number: string | null
          realm_id: string
          status: string
          updated_at: string
          work_order_id: string
        }
        Insert: {
          created_at?: string
          error_message?: string | null
          exported_at?: string | null
          id?: string
          intuit_tid?: string | null
          organization_id: string
          pdf_attachment_error?: string | null
          pdf_attachment_intuit_tid?: string | null
          pdf_attachment_status?: string | null
          quickbooks_environment?: string | null
          quickbooks_invoice_id?: string | null
          quickbooks_invoice_number?: string | null
          realm_id: string
          status: string
          updated_at?: string
          work_order_id: string
        }
        Update: {
          created_at?: string
          error_message?: string | null
          exported_at?: string | null
          id?: string
          intuit_tid?: string | null
          organization_id?: string
          pdf_attachment_error?: string | null
          pdf_attachment_intuit_tid?: string | null
          pdf_attachment_status?: string | null
          quickbooks_environment?: string | null
          quickbooks_invoice_id?: string | null
          quickbooks_invoice_number?: string | null
          realm_id?: string
          status?: string
          updated_at?: string
          work_order_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "quickbooks_export_logs_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "quickbooks_export_logs_work_order_id_fkey"
            columns: ["work_order_id"]
            isOneToOne: false
            referencedRelation: "work_orders"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "quickbooks_export_logs_work_order_id_fkey"
            columns: ["work_order_id"]
            isOneToOne: false
            referencedRelation: "work_orders_needing_follow_up"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "quickbooks_export_logs_work_order_id_fkey"
            columns: ["work_order_id"]
            isOneToOne: false
            referencedRelation: "work_orders_needing_planning"
            referencedColumns: ["id"]
          },
        ]
      }
      quickbooks_invoice_status_events: {
        Row: {
          attempts: number
          created_at: string
          delivery_key: string | null
          entity_id: string
          entity_name: string
          event_time: string
          id: string
          last_error: string | null
          operation: string
          organization_id: string
          processed_at: string | null
          raw_event: Json
          realm_id: string
          status: string
          updated_at: string
        }
        Insert: {
          attempts?: number
          created_at?: string
          delivery_key?: string | null
          entity_id: string
          entity_name: string
          event_time: string
          id?: string
          last_error?: string | null
          operation: string
          organization_id: string
          processed_at?: string | null
          raw_event: Json
          realm_id: string
          status?: string
          updated_at?: string
        }
        Update: {
          attempts?: number
          created_at?: string
          delivery_key?: string | null
          entity_id?: string
          entity_name?: string
          event_time?: string
          id?: string
          last_error?: string | null
          operation?: string
          organization_id?: string
          processed_at?: string | null
          raw_event?: Json
          realm_id?: string
          status?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "quickbooks_invoice_status_events_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
        ]
      }
      quickbooks_oauth_sessions: {
        Row: {
          created_at: string
          expires_at: string
          id: string
          nonce: string
          organization_id: string
          origin_url: string | null
          redirect_url: string | null
          session_token: string
          used_at: string | null
          user_id: string
        }
        Insert: {
          created_at?: string
          expires_at: string
          id?: string
          nonce: string
          organization_id: string
          origin_url?: string | null
          redirect_url?: string | null
          session_token: string
          used_at?: string | null
          user_id: string
        }
        Update: {
          created_at?: string
          expires_at?: string
          id?: string
          nonce?: string
          organization_id?: string
          origin_url?: string | null
          redirect_url?: string | null
          session_token?: string
          used_at?: string | null
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "quickbooks_oauth_sessions_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
        ]
      }
      quickbooks_team_customers: {
        Row: {
          created_at: string
          display_name: string
          id: string
          organization_id: string
          quickbooks_customer_id: string
          team_id: string
          updated_at: string
        }
        Insert: {
          created_at?: string
          display_name: string
          id?: string
          organization_id: string
          quickbooks_customer_id: string
          team_id: string
          updated_at?: string
        }
        Update: {
          created_at?: string
          display_name?: string
          id?: string
          organization_id?: string
          quickbooks_customer_id?: string
          team_id?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "quickbooks_team_customers_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "quickbooks_team_customers_team_id_fkey"
            columns: ["team_id"]
            isOneToOne: false
            referencedRelation: "teams"
            referencedColumns: ["id"]
          },
        ]
      }
      record_export_artifacts: {
        Row: {
          artifact_kind: string
          created_at: string
          export_channel: string
          id: string
          last_exported_at: string
          last_exported_by: string | null
          metadata: Json | null
          organization_id: string
          provider: string
          provider_file_id: string
          provider_parent_id: string | null
          record_id: string
          record_type: string
          status: string
          updated_at: string
          web_view_link: string
        }
        Insert: {
          artifact_kind: string
          created_at?: string
          export_channel: string
          id?: string
          last_exported_at?: string
          last_exported_by?: string | null
          metadata?: Json | null
          organization_id: string
          provider?: string
          provider_file_id: string
          provider_parent_id?: string | null
          record_id: string
          record_type: string
          status?: string
          updated_at?: string
          web_view_link: string
        }
        Update: {
          artifact_kind?: string
          created_at?: string
          export_channel?: string
          id?: string
          last_exported_at?: string
          last_exported_by?: string | null
          metadata?: Json | null
          organization_id?: string
          provider?: string
          provider_file_id?: string
          provider_parent_id?: string | null
          record_id?: string
          record_type?: string
          status?: string
          updated_at?: string
          web_view_link?: string
        }
        Relationships: [
          {
            foreignKeyName: "record_export_artifacts_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
        ]
      }
      retired_costs: {
        Row: {
          id: string
        }
        Insert: {
          id: string
        }
        Update: {
          id?: string
        }
        Relationships: []
      }
      scan_follow_up_events: {
        Row: {
          entity_id: string | null
          entity_type: string | null
          equipment_id: string
          event_type: string
          id: string
          metadata: Json
          performed_at: string
          performed_by: string
          performed_by_name: string | null
          scan_id: string
        }
        Insert: {
          entity_id?: string | null
          entity_type?: string | null
          equipment_id: string
          event_type: string
          id?: string
          metadata?: Json
          performed_at?: string
          performed_by: string
          performed_by_name?: string | null
          scan_id: string
        }
        Update: {
          entity_id?: string | null
          entity_type?: string | null
          equipment_id?: string
          event_type?: string
          id?: string
          metadata?: Json
          performed_at?: string
          performed_by?: string
          performed_by_name?: string | null
          scan_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "scan_follow_up_events_equipment_id_fkey"
            columns: ["equipment_id"]
            isOneToOne: false
            referencedRelation: "equipment"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "scan_follow_up_events_performed_by_fkey"
            columns: ["performed_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "scan_follow_up_events_performed_by_fkey"
            columns: ["performed_by"]
            isOneToOne: false
            referencedRelation: "user_entitlements"
            referencedColumns: ["user_id"]
          },
          {
            foreignKeyName: "scan_follow_up_events_scan_id_fkey"
            columns: ["scan_id"]
            isOneToOne: false
            referencedRelation: "scans"
            referencedColumns: ["id"]
          },
        ]
      }
      scans: {
        Row: {
          equipment_id: string
          id: string
          location: string | null
          notes: string | null
          scanned_at: string
          scanned_by: string
          scanned_by_name: string | null
        }
        Insert: {
          equipment_id: string
          id?: string
          location?: string | null
          notes?: string | null
          scanned_at?: string
          scanned_by: string
          scanned_by_name?: string | null
        }
        Update: {
          equipment_id?: string
          id?: string
          location?: string | null
          notes?: string | null
          scanned_at?: string
          scanned_by?: string
          scanned_by_name?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "scans_equipment_id_fkey"
            columns: ["equipment_id"]
            isOneToOne: false
            referencedRelation: "equipment"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "scans_scanned_by_fkey"
            columns: ["scanned_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "scans_scanned_by_fkey"
            columns: ["scanned_by"]
            isOneToOne: false
            referencedRelation: "user_entitlements"
            referencedColumns: ["user_id"]
          },
        ]
      }
      support_access_events: {
        Row: {
          actor_id: string | null
          event: string
          grant_id: string
          id: string
          job_id: string | null
          operator_ids: string[] | null
          organization_id: string
          reason: string | null
          recorded_at: string
        }
        Insert: {
          actor_id?: string | null
          event: string
          grant_id: string
          id?: string
          job_id?: string | null
          operator_ids?: string[] | null
          organization_id: string
          reason?: string | null
          recorded_at?: string
        }
        Update: {
          actor_id?: string | null
          event?: string
          grant_id?: string
          id?: string
          job_id?: string | null
          operator_ids?: string[] | null
          organization_id?: string
          reason?: string | null
          recorded_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "support_access_events_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
        ]
      }
      team_members: {
        Row: {
          id: string
          joined_date: string
          role: Database["public"]["Enums"]["team_member_role"]
          team_id: string
          user_id: string
        }
        Insert: {
          id?: string
          joined_date?: string
          role?: Database["public"]["Enums"]["team_member_role"]
          team_id: string
          user_id: string
        }
        Update: {
          id?: string
          joined_date?: string
          role?: Database["public"]["Enums"]["team_member_role"]
          team_id?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "team_members_team_id_fkey"
            columns: ["team_id"]
            isOneToOne: false
            referencedRelation: "teams"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "team_members_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "team_members_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "user_entitlements"
            referencedColumns: ["user_id"]
          },
        ]
      }
      teams: {
        Row: {
          created_at: string
          customer_id: string | null
          description: string | null
          id: string
          image_url: string | null
          location_address: string | null
          location_city: string | null
          location_country: string | null
          location_lat: number | null
          location_lng: number | null
          location_state: string | null
          name: string
          organization_id: string
          override_equipment_location: boolean
          preferred_view: string
          team_lead_id: string | null
          updated_at: string
        }
        Insert: {
          created_at?: string
          customer_id?: string | null
          description?: string | null
          id?: string
          image_url?: string | null
          location_address?: string | null
          location_city?: string | null
          location_country?: string | null
          location_lat?: number | null
          location_lng?: number | null
          location_state?: string | null
          name: string
          organization_id: string
          override_equipment_location?: boolean
          preferred_view?: string
          team_lead_id?: string | null
          updated_at?: string
        }
        Update: {
          created_at?: string
          customer_id?: string | null
          description?: string | null
          id?: string
          image_url?: string | null
          location_address?: string | null
          location_city?: string | null
          location_country?: string | null
          location_lat?: number | null
          location_lng?: number | null
          location_state?: string | null
          name?: string
          organization_id?: string
          override_equipment_location?: boolean
          preferred_view?: string
          team_lead_id?: string | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "teams_customer_id_fkey"
            columns: ["customer_id"]
            isOneToOne: false
            referencedRelation: "customers"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "teams_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "teams_team_lead_id_fkey"
            columns: ["team_lead_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "teams_team_lead_id_fkey"
            columns: ["team_lead_id"]
            isOneToOne: false
            referencedRelation: "user_entitlements"
            referencedColumns: ["user_id"]
          },
        ]
      }
      terms_acceptances: {
        Row: {
          accepted_at: string
          accepted_by_email: string | null
          created_at: string
          id: string
          ip_address: string
          privacy_version_hash: string
          terms_version_hash: string
          user_agent: string
          user_id: string | null
        }
        Insert: {
          accepted_at: string
          accepted_by_email?: string | null
          created_at?: string
          id?: string
          ip_address: string
          privacy_version_hash: string
          terms_version_hash: string
          user_agent: string
          user_id?: string | null
        }
        Update: {
          accepted_at?: string
          accepted_by_email?: string | null
          created_at?: string
          id?: string
          ip_address?: string
          privacy_version_hash?: string
          terms_version_hash?: string
          user_agent?: string
          user_id?: string | null
        }
        Relationships: []
      }
      ticket_comments: {
        Row: {
          author: string
          body: string
          created_at: string
          github_comment_id: number
          id: string
          is_from_team: boolean | null
          ticket_id: string
        }
        Insert: {
          author: string
          body: string
          created_at?: string
          github_comment_id: number
          id?: string
          is_from_team?: boolean | null
          ticket_id: string
        }
        Update: {
          author?: string
          body?: string
          created_at?: string
          github_comment_id?: number
          id?: string
          is_from_team?: boolean | null
          ticket_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "ticket_comments_ticket_id_fkey"
            columns: ["ticket_id"]
            isOneToOne: false
            referencedRelation: "tickets"
            referencedColumns: ["id"]
          },
        ]
      }
      ticket_deliveries: {
        Row: {
          created_at: string
          delivered_at: string | null
          evidence: Json
          request_id: string
          ticket_id: string
          user_id: string
        }
        Insert: {
          created_at?: string
          delivered_at?: string | null
          evidence?: Json
          request_id: string
          ticket_id: string
          user_id: string
        }
        Update: {
          created_at?: string
          delivered_at?: string | null
          evidence?: Json
          request_id?: string
          ticket_id?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "ticket_deliveries_ticket_id_fkey"
            columns: ["ticket_id"]
            isOneToOne: true
            referencedRelation: "tickets"
            referencedColumns: ["id"]
          },
        ]
      }
      tickets: {
        Row: {
          closed_at: string | null
          created_at: string
          description: string
          github_issue_number: number | null
          github_issue_url: string | null
          id: string
          metadata: Json | null
          status: string
          title: string
          updated_at: string | null
          user_id: string
        }
        Insert: {
          closed_at?: string | null
          created_at?: string
          description: string
          github_issue_number?: number | null
          github_issue_url?: string | null
          id?: string
          metadata?: Json | null
          status?: string
          title: string
          updated_at?: string | null
          user_id: string
        }
        Update: {
          closed_at?: string | null
          created_at?: string
          description?: string
          github_issue_number?: number | null
          github_issue_url?: string | null
          id?: string
          metadata?: Json | null
          status?: string
          title?: string
          updated_at?: string | null
          user_id?: string
        }
        Relationships: []
      }
      user_dashboard_preferences: {
        Row: {
          active_widgets: string[]
          created_at: string
          id: string
          layouts: Json | null
          organization_id: string
          updated_at: string
          user_id: string
        }
        Insert: {
          active_widgets?: string[]
          created_at?: string
          id?: string
          layouts?: Json | null
          organization_id: string
          updated_at?: string
          user_id: string
        }
        Update: {
          active_widgets?: string[]
          created_at?: string
          id?: string
          layouts?: Json | null
          organization_id?: string
          updated_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "user_dashboard_preferences_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
        ]
      }
      user_departure_queue: {
        Row: {
          completed_at: string | null
          created_at: string
          error_message: string | null
          id: string
          last_batch_at: string | null
          organization_id: string
          retry_count: number | null
          started_at: string | null
          status: string
          tables_to_process: Json
          user_email: string
          user_id: string
          user_name: string
        }
        Insert: {
          completed_at?: string | null
          created_at?: string
          error_message?: string | null
          id?: string
          last_batch_at?: string | null
          organization_id: string
          retry_count?: number | null
          started_at?: string | null
          status?: string
          tables_to_process?: Json
          user_email: string
          user_id: string
          user_name: string
        }
        Update: {
          completed_at?: string | null
          created_at?: string
          error_message?: string | null
          id?: string
          last_batch_at?: string | null
          organization_id?: string
          retry_count?: number | null
          started_at?: string | null
          status?: string
          tables_to_process?: Json
          user_email?: string
          user_id?: string
          user_name?: string
        }
        Relationships: [
          {
            foreignKeyName: "user_departure_queue_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
        ]
      }
      webhook_events: {
        Row: {
          event_id: string
          processed_at: string
        }
        Insert: {
          event_id: string
          processed_at?: string
        }
        Update: {
          event_id?: string
          processed_at?: string
        }
        Relationships: []
      }
      work_order_costs: {
        Row: {
          created_at: string
          created_by: string
          created_by_name: string | null
          description: string
          id: string
          inventory_item_id: string | null
          original_quantity: number | null
          quantity: number
          total_price_cents: number | null
          unit_price_cents: number
          updated_at: string
          work_order_id: string
        }
        Insert: {
          created_at?: string
          created_by: string
          created_by_name?: string | null
          description: string
          id?: string
          inventory_item_id?: string | null
          original_quantity?: number | null
          quantity?: number
          total_price_cents?: number | null
          unit_price_cents?: number
          updated_at?: string
          work_order_id: string
        }
        Update: {
          created_at?: string
          created_by?: string
          created_by_name?: string | null
          description?: string
          id?: string
          inventory_item_id?: string | null
          original_quantity?: number | null
          quantity?: number
          total_price_cents?: number | null
          unit_price_cents?: number
          updated_at?: string
          work_order_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "work_order_costs_inventory_item_id_fkey"
            columns: ["inventory_item_id"]
            isOneToOne: false
            referencedRelation: "inventory_items"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "work_order_costs_work_order_id_fkey"
            columns: ["work_order_id"]
            isOneToOne: false
            referencedRelation: "work_orders"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "work_order_costs_work_order_id_fkey"
            columns: ["work_order_id"]
            isOneToOne: false
            referencedRelation: "work_orders_needing_follow_up"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "work_order_costs_work_order_id_fkey"
            columns: ["work_order_id"]
            isOneToOne: false
            referencedRelation: "work_orders_needing_planning"
            referencedColumns: ["id"]
          },
        ]
      }
      work_order_equipment: {
        Row: {
          created_at: string
          equipment_id: string
          id: string
          is_primary: boolean
          work_order_id: string
        }
        Insert: {
          created_at?: string
          equipment_id: string
          id?: string
          is_primary?: boolean
          work_order_id: string
        }
        Update: {
          created_at?: string
          equipment_id?: string
          id?: string
          is_primary?: boolean
          work_order_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "work_order_equipment_equipment_id_fkey"
            columns: ["equipment_id"]
            isOneToOne: false
            referencedRelation: "equipment"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "work_order_equipment_work_order_id_fkey"
            columns: ["work_order_id"]
            isOneToOne: false
            referencedRelation: "work_orders"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "work_order_equipment_work_order_id_fkey"
            columns: ["work_order_id"]
            isOneToOne: false
            referencedRelation: "work_orders_needing_follow_up"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "work_order_equipment_work_order_id_fkey"
            columns: ["work_order_id"]
            isOneToOne: false
            referencedRelation: "work_orders_needing_planning"
            referencedColumns: ["id"]
          },
        ]
      }
      work_order_images: {
        Row: {
          created_at: string
          description: string | null
          file_name: string
          file_size: number | null
          file_url: string
          id: string
          mime_type: string | null
          note_id: string | null
          uploaded_by: string
          uploaded_by_name: string | null
          work_order_id: string
        }
        Insert: {
          created_at?: string
          description?: string | null
          file_name: string
          file_size?: number | null
          file_url: string
          id?: string
          mime_type?: string | null
          note_id?: string | null
          uploaded_by: string
          uploaded_by_name?: string | null
          work_order_id: string
        }
        Update: {
          created_at?: string
          description?: string | null
          file_name?: string
          file_size?: number | null
          file_url?: string
          id?: string
          mime_type?: string | null
          note_id?: string | null
          uploaded_by?: string
          uploaded_by_name?: string | null
          work_order_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "work_order_images_note_id_fkey"
            columns: ["note_id"]
            isOneToOne: false
            referencedRelation: "work_order_notes"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "work_order_images_work_order_id_fkey"
            columns: ["work_order_id"]
            isOneToOne: false
            referencedRelation: "work_orders"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "work_order_images_work_order_id_fkey"
            columns: ["work_order_id"]
            isOneToOne: false
            referencedRelation: "work_orders_needing_follow_up"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "work_order_images_work_order_id_fkey"
            columns: ["work_order_id"]
            isOneToOne: false
            referencedRelation: "work_orders_needing_planning"
            referencedColumns: ["id"]
          },
        ]
      }
      work_order_invoice_details: {
        Row: {
          created_at: string
          due_date: string | null
          invoice_date: string | null
          organization_id: string
          payment_term_id: string | null
          qb_line_ids: Json
          service_dates: Json
          updated_at: string
          work_order_id: string
        }
        Insert: {
          created_at?: string
          due_date?: string | null
          invoice_date?: string | null
          organization_id: string
          payment_term_id?: string | null
          qb_line_ids?: Json
          service_dates?: Json
          updated_at?: string
          work_order_id: string
        }
        Update: {
          created_at?: string
          due_date?: string | null
          invoice_date?: string | null
          organization_id?: string
          payment_term_id?: string | null
          qb_line_ids?: Json
          service_dates?: Json
          updated_at?: string
          work_order_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "work_order_invoice_details_work_order_fkey"
            columns: ["work_order_id", "organization_id"]
            isOneToOne: false
            referencedRelation: "work_orders"
            referencedColumns: ["id", "organization_id"]
          },
          {
            foreignKeyName: "work_order_invoice_details_work_order_fkey"
            columns: ["work_order_id", "organization_id"]
            isOneToOne: false
            referencedRelation: "work_orders_needing_follow_up"
            referencedColumns: ["id", "organization_id"]
          },
          {
            foreignKeyName: "work_order_invoice_details_work_order_fkey"
            columns: ["work_order_id", "organization_id"]
            isOneToOne: false
            referencedRelation: "work_orders_needing_planning"
            referencedColumns: ["id", "organization_id"]
          },
        ]
      }
      work_order_milestones: {
        Row: {
          created_at: string
          id: string
          milestone: string
          organization_id: string
          scheduled_for: string | null
          work_order_id: string
        }
        Insert: {
          created_at?: string
          id?: string
          milestone: string
          organization_id: string
          scheduled_for?: string | null
          work_order_id: string
        }
        Update: {
          created_at?: string
          id?: string
          milestone?: string
          organization_id?: string
          scheduled_for?: string | null
          work_order_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "work_order_milestones_work_order_id_organization_id_fkey"
            columns: ["work_order_id", "organization_id"]
            isOneToOne: false
            referencedRelation: "work_orders"
            referencedColumns: ["id", "organization_id"]
          },
          {
            foreignKeyName: "work_order_milestones_work_order_id_organization_id_fkey"
            columns: ["work_order_id", "organization_id"]
            isOneToOne: false
            referencedRelation: "work_orders_needing_follow_up"
            referencedColumns: ["id", "organization_id"]
          },
          {
            foreignKeyName: "work_order_milestones_work_order_id_organization_id_fkey"
            columns: ["work_order_id", "organization_id"]
            isOneToOne: false
            referencedRelation: "work_orders_needing_planning"
            referencedColumns: ["id", "organization_id"]
          },
        ]
      }
      work_order_notes: {
        Row: {
          author_id: string | null
          author_name: string | null
          content: string
          created_at: string
          hours_worked: number | null
          id: string
          is_private: boolean
          last_modified_at: string | null
          last_modified_by: string | null
          machine_hours: number | null
          updated_at: string
          work_order_id: string
        }
        Insert: {
          author_id?: string | null
          author_name?: string | null
          content: string
          created_at?: string
          hours_worked?: number | null
          id?: string
          is_private?: boolean
          last_modified_at?: string | null
          last_modified_by?: string | null
          machine_hours?: number | null
          updated_at?: string
          work_order_id: string
        }
        Update: {
          author_id?: string | null
          author_name?: string | null
          content?: string
          created_at?: string
          hours_worked?: number | null
          id?: string
          is_private?: boolean
          last_modified_at?: string | null
          last_modified_by?: string | null
          machine_hours?: number | null
          updated_at?: string
          work_order_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "fk_work_order_notes_author"
            columns: ["author_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "fk_work_order_notes_author"
            columns: ["author_id"]
            isOneToOne: false
            referencedRelation: "user_entitlements"
            referencedColumns: ["user_id"]
          },
          {
            foreignKeyName: "work_order_notes_last_modified_by_fkey"
            columns: ["last_modified_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "work_order_notes_last_modified_by_fkey"
            columns: ["last_modified_by"]
            isOneToOne: false
            referencedRelation: "user_entitlements"
            referencedColumns: ["user_id"]
          },
          {
            foreignKeyName: "work_order_notes_work_order_id_fkey"
            columns: ["work_order_id"]
            isOneToOne: false
            referencedRelation: "work_orders"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "work_order_notes_work_order_id_fkey"
            columns: ["work_order_id"]
            isOneToOne: false
            referencedRelation: "work_orders_needing_follow_up"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "work_order_notes_work_order_id_fkey"
            columns: ["work_order_id"]
            isOneToOne: false
            referencedRelation: "work_orders_needing_planning"
            referencedColumns: ["id"]
          },
        ]
      }
      work_order_status_history: {
        Row: {
          changed_at: string
          changed_by: string
          changed_by_name: string | null
          created_at: string
          id: string
          is_historical_creation: boolean | null
          metadata: Json | null
          new_status: Database["public"]["Enums"]["work_order_status"]
          old_status: Database["public"]["Enums"]["work_order_status"] | null
          reason: string | null
          work_order_id: string
        }
        Insert: {
          changed_at?: string
          changed_by: string
          changed_by_name?: string | null
          created_at?: string
          id?: string
          is_historical_creation?: boolean | null
          metadata?: Json | null
          new_status: Database["public"]["Enums"]["work_order_status"]
          old_status?: Database["public"]["Enums"]["work_order_status"] | null
          reason?: string | null
          work_order_id: string
        }
        Update: {
          changed_at?: string
          changed_by?: string
          changed_by_name?: string | null
          created_at?: string
          id?: string
          is_historical_creation?: boolean | null
          metadata?: Json | null
          new_status?: Database["public"]["Enums"]["work_order_status"]
          old_status?: Database["public"]["Enums"]["work_order_status"] | null
          reason?: string | null
          work_order_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "work_order_status_history_changed_by_fkey"
            columns: ["changed_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "work_order_status_history_changed_by_fkey"
            columns: ["changed_by"]
            isOneToOne: false
            referencedRelation: "user_entitlements"
            referencedColumns: ["user_id"]
          },
          {
            foreignKeyName: "work_order_status_history_work_order_id_fkey"
            columns: ["work_order_id"]
            isOneToOne: false
            referencedRelation: "work_orders"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "work_order_status_history_work_order_id_fkey"
            columns: ["work_order_id"]
            isOneToOne: false
            referencedRelation: "work_orders_needing_follow_up"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "work_order_status_history_work_order_id_fkey"
            columns: ["work_order_id"]
            isOneToOne: false
            referencedRelation: "work_orders_needing_planning"
            referencedColumns: ["id"]
          },
        ]
      }
      work_orders: {
        Row: {
          acceptance_date: string | null
          assignee_id: string | null
          assignee_name: string | null
          completed_date: string | null
          created_by: string
          created_by_admin: string | null
          created_by_name: string | null
          created_date: string
          description: string
          due_date: string | null
          due_date_has_time: boolean
          equipment_id: string
          equipment_working_hours_at_creation: number | null
          estimated_hours: number | null
          has_pm: boolean
          historical_notes: string | null
          historical_start_date: string | null
          id: string
          invoice_balance_cents: number | null
          invoice_due_date: string | null
          invoice_last_attempt_at: string | null
          invoice_last_checked_at: string | null
          invoice_last_synced_at: string | null
          invoice_paid_at: string | null
          invoice_sent_at: string | null
          invoice_status: string | null
          invoice_sync_error: string | null
          is_historical: boolean
          organization_id: string
          pm_required: boolean
          primary_image_id: string | null
          priority: Database["public"]["Enums"]["work_order_priority"]
          quickbooks_invoice_environment: string | null
          quickbooks_invoice_id: string | null
          quickbooks_invoice_number: string | null
          quickbooks_modified_at: string | null
          quickbooks_realm_id: string | null
          quickbooks_sync_excluded: boolean
          quickbooks_sync_token: number | null
          status: Database["public"]["Enums"]["work_order_status"]
          title: string
          updated_at: string
        }
        Insert: {
          acceptance_date?: string | null
          assignee_id?: string | null
          assignee_name?: string | null
          completed_date?: string | null
          created_by: string
          created_by_admin?: string | null
          created_by_name?: string | null
          created_date?: string
          description: string
          due_date?: string | null
          due_date_has_time?: boolean
          equipment_id: string
          equipment_working_hours_at_creation?: number | null
          estimated_hours?: number | null
          has_pm?: boolean
          historical_notes?: string | null
          historical_start_date?: string | null
          id?: string
          invoice_balance_cents?: number | null
          invoice_due_date?: string | null
          invoice_last_attempt_at?: string | null
          invoice_last_checked_at?: string | null
          invoice_last_synced_at?: string | null
          invoice_paid_at?: string | null
          invoice_sent_at?: string | null
          invoice_status?: string | null
          invoice_sync_error?: string | null
          is_historical?: boolean
          organization_id: string
          pm_required?: boolean
          primary_image_id?: string | null
          priority?: Database["public"]["Enums"]["work_order_priority"]
          quickbooks_invoice_environment?: string | null
          quickbooks_invoice_id?: string | null
          quickbooks_invoice_number?: string | null
          quickbooks_modified_at?: string | null
          quickbooks_realm_id?: string | null
          quickbooks_sync_excluded?: boolean
          quickbooks_sync_token?: number | null
          status?: Database["public"]["Enums"]["work_order_status"]
          title: string
          updated_at?: string
        }
        Update: {
          acceptance_date?: string | null
          assignee_id?: string | null
          assignee_name?: string | null
          completed_date?: string | null
          created_by?: string
          created_by_admin?: string | null
          created_by_name?: string | null
          created_date?: string
          description?: string
          due_date?: string | null
          due_date_has_time?: boolean
          equipment_id?: string
          equipment_working_hours_at_creation?: number | null
          estimated_hours?: number | null
          has_pm?: boolean
          historical_notes?: string | null
          historical_start_date?: string | null
          id?: string
          invoice_balance_cents?: number | null
          invoice_due_date?: string | null
          invoice_last_attempt_at?: string | null
          invoice_last_checked_at?: string | null
          invoice_last_synced_at?: string | null
          invoice_paid_at?: string | null
          invoice_sent_at?: string | null
          invoice_status?: string | null
          invoice_sync_error?: string | null
          is_historical?: boolean
          organization_id?: string
          pm_required?: boolean
          primary_image_id?: string | null
          priority?: Database["public"]["Enums"]["work_order_priority"]
          quickbooks_invoice_environment?: string | null
          quickbooks_invoice_id?: string | null
          quickbooks_invoice_number?: string | null
          quickbooks_modified_at?: string | null
          quickbooks_realm_id?: string | null
          quickbooks_sync_excluded?: boolean
          quickbooks_sync_token?: number | null
          status?: Database["public"]["Enums"]["work_order_status"]
          title?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "work_orders_assignee_id_fkey"
            columns: ["assignee_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "work_orders_assignee_id_fkey"
            columns: ["assignee_id"]
            isOneToOne: false
            referencedRelation: "user_entitlements"
            referencedColumns: ["user_id"]
          },
          {
            foreignKeyName: "work_orders_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "work_orders_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "user_entitlements"
            referencedColumns: ["user_id"]
          },
          {
            foreignKeyName: "work_orders_equipment_id_fkey"
            columns: ["equipment_id"]
            isOneToOne: false
            referencedRelation: "equipment"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "work_orders_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "work_orders_primary_image_id_fkey"
            columns: ["primary_image_id"]
            isOneToOne: false
            referencedRelation: "work_order_images"
            referencedColumns: ["id"]
          },
        ]
      }
      workspace_directory_runs: {
        Row: {
          actor: string
          completed_at: string | null
          credential_id: string
          domain: string
          organization_id: string
          run_id: string
          started_at: string
        }
        Insert: {
          actor: string
          completed_at?: string | null
          credential_id: string
          domain: string
          organization_id: string
          run_id?: string
          started_at?: string
        }
        Update: {
          actor?: string
          completed_at?: string | null
          credential_id?: string
          domain?: string
          organization_id?: string
          run_id?: string
          started_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "workspace_directory_runs_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: true
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
        ]
      }
      workspace_domains: {
        Row: {
          created_at: string
          domain: string
          organization_id: string
        }
        Insert: {
          created_at?: string
          domain: string
          organization_id: string
        }
        Update: {
          created_at?: string
          domain?: string
          organization_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "workspace_domains_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
        ]
      }
      workspace_personal_org_merge_requests: {
        Row: {
          completed_at: string | null
          created_at: string
          expires_at: string
          id: string
          request_reason: string | null
          requested_by_name: string
          requested_by_user_id: string
          requested_for_name: string
          requested_for_user_id: string
          responded_at: string | null
          response_reason: string | null
          status: string
          workspace_org_id: string
        }
        Insert: {
          completed_at?: string | null
          created_at?: string
          expires_at?: string
          id?: string
          request_reason?: string | null
          requested_by_name: string
          requested_by_user_id: string
          requested_for_name: string
          requested_for_user_id: string
          responded_at?: string | null
          response_reason?: string | null
          status?: string
          workspace_org_id: string
        }
        Update: {
          completed_at?: string | null
          created_at?: string
          expires_at?: string
          id?: string
          request_reason?: string | null
          requested_by_name?: string
          requested_by_user_id?: string
          requested_for_name?: string
          requested_for_user_id?: string
          responded_at?: string | null
          response_reason?: string | null
          status?: string
          workspace_org_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "workspace_personal_org_merge_requests_workspace_org_id_fkey"
            columns: ["workspace_org_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
        ]
      }
    }
    Views: {
      pm_templates_check: {
        Row: {
          checklist_item_count: number | null
          created_at: string | null
          created_by: string | null
          description: string | null
          id: string | null
          is_protected: boolean | null
          is_valid: boolean | null
          name: string | null
          organization_id: string | null
          template_data: Json | null
          updated_at: string | null
        }
        Insert: {
          checklist_item_count?: never
          created_at?: string | null
          created_by?: string | null
          description?: string | null
          id?: string | null
          is_protected?: boolean | null
          is_valid?: never
          name?: string | null
          organization_id?: string | null
          template_data?: Json | null
          updated_at?: string | null
        }
        Update: {
          checklist_item_count?: never
          created_at?: string | null
          created_by?: string | null
          description?: string | null
          id?: string | null
          is_protected?: boolean | null
          is_valid?: never
          name?: string | null
          organization_id?: string | null
          template_data?: Json | null
          updated_at?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "pm_checklist_templates_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "pm_checklist_templates_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "user_entitlements"
            referencedColumns: ["user_id"]
          },
          {
            foreignKeyName: "pm_checklist_templates_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
        ]
      }
      user_entitlements: {
        Row: {
          granted_at: string | null
          is_active: boolean | null
          plan: string | null
          subscription_end: string | null
          user_id: string | null
        }
        Insert: {
          granted_at?: never
          is_active?: never
          plan?: never
          subscription_end?: never
          user_id?: string | null
        }
        Update: {
          granted_at?: never
          is_active?: never
          plan?: never
          subscription_end?: never
          user_id?: string | null
        }
        Relationships: []
      }
      work_order_office_reviews: {
        Row: {
          completed_at: string | null
          completion_estimated: boolean | null
          decision: string | null
          decision_at: string | null
          decision_by_name: string | null
          decision_note: string | null
          delivery_confirmed: boolean | null
          equipment_name: string | null
          has_pm: boolean | null
          id: string | null
          invoice_linked: boolean | null
          invoice_status: string | null
          invoice_sync_failed: boolean | null
          needs_attention: boolean | null
          needs_delivery: boolean | null
          needs_delivery_count: number | null
          needs_review: boolean | null
          needs_review_count: number | null
          organization_id: string | null
          paperwork_id: string | null
          paperwork_state: string | null
          quickbooks_invoice_environment: string | null
          quickbooks_invoice_id: string | null
          review_key: string | null
          reviewed_at: string | null
          reviewed_by_name: string | null
          title: string | null
        }
        Relationships: [
          {
            foreignKeyName: "organization_members_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
        ]
      }
      work_order_payment_follow_ups: {
        Row: {
          can_retract: boolean | null
          can_settle: boolean | null
          check_by_name: string | null
          check_count: number | null
          check_note: string | null
          check_recorded_at: string | null
          delivery_at: string | null
          delivery_count: number | null
          delivery_estimated: boolean | null
          delivery_number: number | null
          delivery_reference: string | null
          due_today: boolean | null
          equipment_name: string | null
          follow_up_id: string | null
          has_pm: boolean | null
          id: string | null
          invoice_balance_cents: number | null
          invoice_due_date: string | null
          invoice_last_checked_at: string | null
          invoice_status: string | null
          invoice_sync_failed: boolean | null
          manual_delivery: boolean | null
          needs_attention: boolean | null
          needs_check: boolean | null
          next_check_at: string | null
          organization_id: string | null
          overdue: boolean | null
          overdue_count: number | null
          paperwork_id: string | null
          payment_confirmed: boolean | null
          payment_key: string | null
          quickbooks_invoice_environment: string | null
          quickbooks_invoice_id: string | null
          retracted_at: string | null
          retracted_by_name: string | null
          retraction_reason: string | null
          settled_at: string | null
          settled_by_name: string | null
          settlement_reference: string | null
          sort_at: string | null
          title: string | null
          verify_count: number | null
          verify_first: boolean | null
        }
        Relationships: [
          {
            foreignKeyName: "organization_members_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
        ]
      }
      work_orders_needing_follow_up: {
        Row: {
          assignee_id: string | null
          due_count: number | null
          equipment_name: string | null
          follow_up_key: string | null
          has_pm: boolean | null
          id: string | null
          needs_check: boolean | null
          next_check_at: string | null
          on_hold: boolean | null
          organization_id: string | null
          parts_state: string | null
          progress_review: boolean | null
          since_at: string | null
          since_estimated: boolean | null
          sort_at: string | null
          team_id: string | null
          title: string | null
        }
        Relationships: [
          {
            foreignKeyName: "equipment_team_id_fkey"
            columns: ["team_id"]
            isOneToOne: false
            referencedRelation: "teams"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "work_orders_assignee_id_fkey"
            columns: ["assignee_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "work_orders_assignee_id_fkey"
            columns: ["assignee_id"]
            isOneToOne: false
            referencedRelation: "user_entitlements"
            referencedColumns: ["user_id"]
          },
          {
            foreignKeyName: "work_orders_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
        ]
      }
      work_orders_needing_planning: {
        Row: {
          assignee_id: string | null
          created_date: string | null
          equipment_name: string | null
          has_pm: boolean | null
          id: string | null
          in_shop: boolean | null
          in_shop_since: string | null
          organization_id: string | null
          scheduled_for: string | null
          start_check_at: string | null
          start_check_count: number | null
          team_id: string | null
          title: string | null
          visit_passed: boolean | null
        }
        Relationships: [
          {
            foreignKeyName: "equipment_team_id_fkey"
            columns: ["team_id"]
            isOneToOne: false
            referencedRelation: "teams"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "work_orders_assignee_id_fkey"
            columns: ["assignee_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "work_orders_assignee_id_fkey"
            columns: ["assignee_id"]
            isOneToOne: false
            referencedRelation: "user_entitlements"
            referencedColumns: ["user_id"]
          },
          {
            foreignKeyName: "work_orders_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
        ]
      }
    }
    Functions: {
      _invoke_quickbooks_token_refresh_internal: {
        Args: never
        Returns: undefined
      }
      accept_invitation_atomic: {
        Args: { p_invitation_token: string; p_user_id?: string }
        Returns: Json
      }
      adjust_inventory_quantity: {
        Args: {
          p_delta: number
          p_item_id: string
          p_reason: string
          p_work_order_id?: string
        }
        Returns: number
      }
      adjust_stock_with_receipt: {
        Args: { p_body: Json; p_key: string; p_org: string }
        Returns: Json
      }
      adjust_inventory_quantity_once: {
        Args: {
          p_delta: number
          p_item_id: string
          p_organization_id: string
          p_reason: string
          p_request_id: string
          p_work_order_id?: string
        }
        Returns: number
      }
      anonymize_audit_changes: {
        Args: { p_changes: Json; p_email: string }
        Returns: Json
      }
      anonymize_audit_log_for_user: {
        Args: { p_email: string }
        Returns: number
      }
      apply_account_deletion_storage_metadata: {
        Args: { p_user_id: string }
        Returns: Json
      }
      apply_google_revocation: {
        Args: { p_event: string; p_issued: number; p_org: string }
        Returns: boolean
      }
      apply_import_chunk: {
        Args: {
          p_actor: string
          p_bytes: number
          p_cells: number
          p_digest: string
          p_import: string
          p_index: number
          p_org: string
          p_rows: Json
          p_team: string
        }
        Returns: Json
      }
      apply_pending_admin_grants_for_user: {
        Args: { p_user_id: string }
        Returns: number
      }
      archive_expired_queue_message: {
        Args: { p_msg_id: number; p_queue_name: string; p_read_ct: number }
        Returns: string
      }
      assert_inventory_read_access: {
        Args: { p_organization_id: string }
        Returns: undefined
      }
      assert_org_operator_editable: {
        Args: { p_organization_id: string }
        Returns: undefined
      }
      authorized_export_path: {
        Args: { p_download: boolean; p_job_id: string; p_user_id: string }
        Returns: string
      }
      auto_provision_workspace_organization: {
        Args: {
          p_domain: string
          p_organization_name: string
          p_user_id: string
        }
        Returns: {
          already_existed: boolean
          domain: string
          organization_id: string
        }[]
      }
      backfill_user_profile_and_org: {
        Args: { user_id_val: string }
        Returns: Json
      }
      begin_directory_run: {
        Args: { p_actor: string; p_org: string }
        Returns: string
      }
      bind_quickbooks_consent: {
        Args: {
          p_access: string
          p_access_until: string
          p_consent: string
          p_org: string
          p_realm: string
          p_refresh: string
          p_refresh_until: string
          p_scopes: string
        }
        Returns: boolean
      }
      bulk_set_compatibility_rules: {
        Args: { p_item_id: string; p_organization_id: string; p_rules: Json }
        Returns: number
      }
      bulk_set_pm_template_rules: {
        Args: {
          p_organization_id: string
          p_rules: Json
          p_template_id: string
        }
        Returns: number
      }
      calculate_billable_members: { Args: { org_id: string }; Returns: number }
      calculate_organization_billing: {
        Args: { org_id: string }
        Returns: Json
      }
      can_access_inventory: {
        Args: { p_organization_id: string; p_user_id?: string }
        Returns: boolean
      }
      work_order_service_lines: {
        Args: { p_job: string; p_org: string }
        Returns: Json
      }
      can_access_work_order_costs: {
        Args: { p_user_id?: string; p_work_order_id: string }
        Returns: boolean
      }
      can_edit_equipment_note: {
        Args: {
          p_equipment_id: string
          p_note_id: string
          p_organization_id: string
          p_user_id: string
        }
        Returns: boolean
      }
      can_edit_work_order_note: {
        Args: {
          p_note_id: string
          p_organization_id: string
          p_user_id: string
          p_work_order_id: string
        }
        Returns: boolean
      }
      can_manage_inventory: {
        Args: { p_organization_id: string; p_user_id?: string }
        Returns: boolean
      }
      can_manage_invitation_atomic: {
        Args: { invitation_id: string; user_uuid: string }
        Returns: boolean
      }
      can_manage_invitation_optimized: {
        Args: { invitation_id: string; user_uuid: string }
        Returns: boolean
      }
      can_manage_invitation_safe: {
        Args: { invitation_id: string; user_uuid: string }
        Returns: boolean
      }
      can_manage_manual_external_customer_contact: {
        Args: { p_customer_id: string; p_organization_id: string }
        Returns: boolean
      }
      can_user_manage_quickbooks: {
        Args: { p_organization_id: string; p_user_id: string }
        Returns: boolean
      }
      cancel_ownership_transfer: {
        Args: { p_transfer_id: string }
        Returns: Json
      }
      change_order_status_once: {
        Args: { p_body: Json; p_key: string; p_org: string }
        Returns: Json
      }
      check_admin_bypass_fixed: {
        Args: { org_id: string; user_uuid: string }
        Returns: boolean
      }
      check_admin_permission_safe: {
        Args: { org_id: string; user_uuid: string }
        Returns: boolean
      }
      check_admin_with_context: {
        Args: { bypass_context?: string; org_id: string; user_uuid: string }
        Returns: boolean
      }
      check_email_exists_in_auth: {
        Args: { p_email: string }
        Returns: boolean
      }
      check_export_rate_limit: {
        Args: { p_organization_id: string; p_user_id: string }
        Returns: boolean
      }
      check_member_bypass_fixed: {
        Args: { org_id: string; user_uuid: string }
        Returns: boolean
      }
      check_org_access_direct: {
        Args: { org_id: string; user_uuid: string }
        Returns: boolean
      }
      check_org_access_secure: {
        Args: { org_id: string; user_uuid: string }
        Returns: boolean
      }
      check_org_admin_secure: {
        Args: { org_id: string; user_uuid: string }
        Returns: boolean
      }
      check_storage_limit: {
        Args: {
          file_size_bytes: number
          max_storage_gb?: number
          org_id: string
        }
        Returns: Json
      }
      check_team_access_secure: {
        Args: { team_uuid: string; user_uuid: string }
        Returns: boolean
      }
      check_team_role_secure: {
        Args: { required_role: string; team_uuid: string; user_uuid: string }
        Returns: boolean
      }
      checkout_quickbooks_pair: {
        Args: { p_id: string; p_org: string; p_realm: string; p_window: number }
        Returns: Json
      }
      claim_invitation_delivery: {
        Args: { p_actor: string; p_id: string; p_org: string }
        Returns: Json
      }
      claim_provisioned_memberships: {
        Args: { p_user_id: string }
        Returns: number
      }
      claim_quickbooks_invoice_status_events: {
        Args: { p_batch_size: number }
        Returns: {
          attempts: number
          entity_id: string
          entity_name: string
          id: string
          operation: string
          organization_id: string
          realm_id: string
        }[]
      }
      claim_service_tag: {
        Args: {
          p_accepted: boolean
          p_org: string
          p_proof: string
          p_tag: string
        }
        Returns: string
      }
      cleanup_expired_export_results: {
        Args: { p_retention_days?: number }
        Returns: number
      }
      cleanup_expired_gws_oauth_sessions: { Args: never; Returns: number }
      cleanup_expired_invitations: { Args: never; Returns: number }
      cleanup_expired_quickbooks_oauth_sessions: {
        Args: never
        Returns: number
      }
      cleanup_expired_support_access: { Args: never; Returns: number }
      cleanup_old_departure_queue: { Args: never; Returns: number }
      cleanup_old_export_logs: { Args: never; Returns: number }
      cleanup_old_notifications: { Args: never; Returns: undefined }
      cleanup_stale_gws_directory_users: { Args: never; Returns: number }
      clear_rls_context: { Args: never; Returns: undefined }
      complete_product_onboarding: {
        Args: { p_organization_id: string }
        Returns: undefined
      }
      consume_file_removal_challenge: {
        Args: { p_challenge: string }
        Returns: boolean
      }
      consume_quickbooks_consent: {
        Args: { p_nonce: string; p_session_token: string }
        Returns: {
          id: string
          is_valid: boolean
          nonce: string
          organization_id: string
          origin_url: string
          redirect_url: string
          user_id: string
        }[]
      }
      convert_work_order_to_historical: {
        Args: {
          p_events: Json
          p_organization_id: string
          p_skip_audit?: boolean
          p_work_order_id: string
        }
        Returns: Json
      }
      count_equipment_matching_pm_rules: {
        Args: { p_organization_id: string; p_rules: Json }
        Returns: number
      }
      count_equipment_matching_rules: {
        Args: { p_organization_id: string; p_rules: Json }
        Returns: number
      }
      create_google_workspace_oauth_session: {
        Args: {
          p_organization_id?: string
          p_origin_url?: string
          p_redirect_url?: string
        }
        Returns: {
          expires_at: string
          nonce: string
          session_token: string
        }[]
      }
      create_historical_work_order_with_pm:
        | {
            Args: {
              p_assignee_id?: string
              p_completed_date?: string
              p_description: string
              p_due_date?: string
              p_equipment_id: string
              p_has_pm?: boolean
              p_historical_notes?: string
              p_historical_start_date: string
              p_organization_id: string
              p_pm_checklist_data?: Json
              p_pm_completion_date?: string
              p_pm_notes?: string
              p_pm_status?: string
              p_priority: Database["public"]["Enums"]["work_order_priority"]
              p_status: Database["public"]["Enums"]["work_order_status"]
              p_title: string
            }
            Returns: Json
          }
        | {
            Args: {
              p_assignee_id?: string
              p_completed_date?: string
              p_description: string
              p_due_date?: string
              p_equipment_id: string
              p_has_pm?: boolean
              p_historical_notes?: string
              p_historical_start_date: string
              p_organization_id: string
              p_pm_checklist_data?: Json
              p_pm_completion_date?: string
              p_pm_notes?: string
              p_pm_status?: string
              p_priority: Database["public"]["Enums"]["work_order_priority"]
              p_status: Database["public"]["Enums"]["work_order_status"]
              p_timeline_events?: Json
              p_title: string
            }
            Returns: Json
          }
      create_inventory_item_once: {
        Args: {
          p_equipment_ids: string[]
          p_item: Json
          p_item_id: string
          p_organization_id: string
          p_rules: Json
        }
        Returns: {
          created_at: string
          created_by: string | null
          created_by_name: string | null
          default_unit_cost: number | null
          description: string | null
          external_id: string | null
          id: string
          image_url: string | null
          location: string | null
          location_address: string | null
          location_city: string | null
          location_country: string | null
          location_lat: number | null
          location_lng: number | null
          location_state: string | null
          low_stock_threshold: number
          name: string
          organization_id: string
          quantity_on_hand: number
          sku: string | null
          updated_at: string
        }
        SetofOptions: {
          from: "*"
          to: "inventory_items"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      create_invitation_atomic: {
        Args: {
          p_email: string
          p_invited_by?: string
          p_message?: string
          p_organization_id: string
          p_role: string
        }
        Returns: string
      }
      create_invitation_bypass: {
        Args: {
          p_email: string
          p_invited_by?: string
          p_message?: string
          p_organization_id: string
          p_role: string
        }
        Returns: string
      }
      create_invitation_bypass_optimized: {
        Args: {
          p_email: string
          p_invited_by?: string
          p_message?: string
          p_organization_id: string
          p_role: string
        }
        Returns: string
      }
      create_invitation_with_context: {
        Args: {
          p_email: string
          p_invited_by?: string
          p_message?: string
          p_organization_id: string
          p_role: string
        }
        Returns: string
      }
      create_manual_external_customer_contact: {
        Args: {
          p_customer_id: string
          p_email?: string
          p_name: string
          p_notes?: string
          p_organization_id: string
          p_phone?: string
          p_role?: string
        }
        Returns: {
          created_at: string | null
          customer_id: string
          email: string | null
          id: string
          last_synced_at: string | null
          name: string
          notes: string | null
          phone: string | null
          role: string | null
          source: string
          source_external_id: string | null
          source_field: string | null
          source_payload: Json | null
          updated_at: string | null
        }
        SetofOptions: {
          from: "*"
          to: "external_customer_contacts"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      create_operator_checkin_assignment: {
        Args: {
          p_enabled?: boolean
          p_equipment_id: string
          p_organization_id: string
          p_template_id: string
        }
        Returns: {
          raw_token: string
          settings_id: string
        }[]
      }
      create_quick_form: {
        Args: {
          p_description: string
          p_form_data: Json
          p_name: string
          p_organization_id: string
        }
        Returns: {
          quick_form_id: string
          raw_token: string
        }[]
      }
      create_quickbooks_oauth_session: {
        Args: {
          p_organization_id: string
          p_origin_url?: string
          p_redirect_url?: string
        }
        Returns: {
          expires_at: string
          nonce: string
          session_token: string
        }[]
      }
      create_team_with_customer: {
        Args: { p_customer_name: string; p_team: Json }
        Returns: {
          created_at: string
          customer_id: string | null
          description: string | null
          id: string
          image_url: string | null
          location_address: string | null
          location_city: string | null
          location_country: string | null
          location_lat: number | null
          location_lng: number | null
          location_state: string | null
          name: string
          organization_id: string
          override_equipment_location: boolean
          preferred_view: string
          team_lead_id: string | null
          updated_at: string
        }
        SetofOptions: {
          from: "*"
          to: "teams"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      create_team_with_manager: {
        Args: { p_team: Json }
        Returns: {
          created_at: string
          customer_id: string | null
          description: string | null
          id: string
          image_url: string | null
          location_address: string | null
          location_city: string | null
          location_country: string | null
          location_lat: number | null
          location_lng: number | null
          location_state: string | null
          name: string
          organization_id: string
          override_equipment_location: boolean
          preferred_view: string
          team_lead_id: string | null
          updated_at: string
        }
        SetofOptions: {
          from: "*"
          to: "teams"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      create_work_order_notifications: {
        Args: {
          changed_by_user_id: string
          new_status: string
          work_order_uuid: string
        }
        Returns: undefined
      }
      create_work_order_once: { Args: { p_order: Json }; Returns: string }
      create_workspace_organization_for_domain: {
        Args: { p_domain: string; p_organization_name: string }
        Returns: {
          domain: string
          organization_id: string
        }[]
      }
      delete_equipment_atomic: {
        Args: { p_equipment: string; p_org: string }
        Returns: undefined
      }
      delete_equipment_note: {
        Args: {
          p_equipment_id: string
          p_note_id: string
          p_organization_id: string
        }
        Returns: Json
      }
      delete_equipment_note_image_audited: {
        Args: {
          p_equipment_id: string
          p_image_id: string
          p_organization_id: string
        }
        Returns: Json
      }
      delete_manual_external_customer_contact: {
        Args: { p_contact_id: string; p_organization_id: string }
        Returns: undefined
      }
      delete_operator_checklist_template: {
        Args: { p_template_id: string }
        Returns: number
      }
      delete_organization: {
        Args: {
          p_confirmation_name: string
          p_force?: boolean
          p_organization_id: string
        }
        Returns: Json
      }
      delete_work_order_cascade: {
        Args: { p_work_order_id: string }
        Returns: Json
      }
      delete_work_order_note: {
        Args: {
          p_note_id: string
          p_organization_id: string
          p_work_order_id: string
        }
        Returns: Json
      }
      delete_work_order_note_image_audited: {
        Args: {
          p_image_id: string
          p_organization_id: string
          p_work_order_id: string
        }
        Returns: Json
      }
      disconnect_google_workspace: {
        Args: { p_also_unclaim_domain?: boolean; p_organization_id: string }
        Returns: Json
      }
      disconnect_google_workspace_internal: {
        Args: { p_organization_id: string }
        Returns: Json
      }
      disconnect_quickbooks: {
        Args: { p_organization_id: string; p_realm_id?: string }
        Returns: {
          message: string
          success: boolean
        }[]
      }
      edit_equipment_once: {
        Args: { p_body: Json; p_key: string; p_org: string }
        Returns: {
          equipment_row: Database["public"]["Tables"]["equipment"]["Row"]
          saved_revision: string
        }[]
      }
      edit_inventory_item: {
        Args: { p_body: Json; p_key: string; p_org: string }
        Returns: {
          created_at: string
          created_by: string | null
          created_by_name: string | null
          default_unit_cost: number | null
          description: string | null
          external_id: string | null
          id: string
          image_url: string | null
          location: string | null
          location_address: string | null
          location_city: string | null
          location_country: string | null
          location_lat: number | null
          location_lng: number | null
          location_state: string | null
          low_stock_threshold: number
          name: string
          organization_id: string
          quantity_on_hand: number
          sku: string | null
          updated_at: string
        }
        SetofOptions: {
          from: "*"
          to: "inventory_items"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      edit_order_inspection: {
        Args: { p_body: Json; p_key: string; p_org: string }
        Returns: Json
      }
      edit_order_pm: {
        Args: { p_body: Json; p_key: string; p_org: string }
        Returns: string
      }
      edit_work_order_once: {
        Args: { p_body: Json; p_key: string; p_merge?: Json; p_org: string }
        Returns: Json
      }
      enqueue_export_job: {
        Args: {
          p_organization_id: string
          p_payload?: Json
          p_report_type: string
        }
        Returns: Json
      }
      enqueue_support_ticket: {
        Args: {
          p_description: string
          p_evidence: Json
          p_exempt: boolean
          p_metadata: Json
          p_request_id: string
          p_user_id: string
        }
        Returns: Json
      }
      ensure_personal_organization: {
        Args: { p_user_id: string }
        Returns: string
      }
      equipment_delete_impact: { Args: { p_equipment: string }; Returns: Json }
      equipment_financing: {
        Args: { p_action: string; p_org: string; p_params?: Json }
        Returns: Json
      }
      equipment_rental: {
        Args: { p_action: string; p_org: string; p_params?: Json }
        Returns: Json
      }
      equipment_trade: {
        Args: { p_action: string; p_org: string; p_params?: Json }
        Returns: Json
      }
      equipment_transport: {
        Args: { p_action: string; p_org: string; p_params?: Json }
        Returns: Json
      }
      export_equipment_csv_rows: {
        Args: {
          p_columns?: string[]
          p_limit?: number
          p_location?: string
          p_organization_id: string
          p_status?: string
          p_team_id?: string
        }
        Returns: Json
      }
      export_shop_page: {
        Args: { p_after?: Json; p_org: string; p_section: string }
        Returns: Json
      }
      export_work_orders_csv_rows: {
        Args: {
          p_accessible_team_ids?: string[]
          p_columns?: string[]
          p_date_from?: string
          p_date_to?: string
          p_export_job_id?: string
          p_limit?: number
          p_organization_id: string
          p_priority?: string
          p_status?: string
          p_team_id?: string
        }
        Returns: Json
      }
      finish_directory_run: {
        Args: {
          p_actor: string
          p_domain: string
          p_org: string
          p_run: string
          p_users: Json
        }
        Returns: Json
      }
      finish_invoice_mirror: {
        Args: { p_job: string; p_key: string; p_org: string }
        Returns: boolean
      }
      finished_paperwork: {
        Args: { p_action: string; p_organization_id: string; p_params?: Json }
        Returns: Json
      }
      fulfill_dsr_deletion: {
        Args: { p_admin_user_id: string; p_dsr_request_id: string }
        Returns: Json
      }
      get_alternates_for_inventory_item: {
        Args: { p_inventory_item_id: string; p_organization_id: string }
        Returns: {
          default_unit_cost: number
          group_id: string
          group_name: string
          group_notes: string
          group_status: Database["public"]["Enums"]["verification_status"]
          group_verified: boolean
          identifier_id: string
          identifier_manufacturer: string
          identifier_type: Database["public"]["Enums"]["part_identifier_type"]
          identifier_value: string
          image_url: string
          inventory_item_id: string
          inventory_name: string
          inventory_sku: string
          is_in_stock: boolean
          is_low_stock: boolean
          is_primary: boolean
          is_source_item: boolean
          location: string
          low_stock_threshold: number
          quantity_on_hand: number
        }[]
      }
      get_alternates_for_part_number: {
        Args: { p_organization_id: string; p_part_number: string }
        Returns: {
          default_unit_cost: number
          group_id: string
          group_name: string
          group_notes: string
          group_status: Database["public"]["Enums"]["verification_status"]
          group_verified: boolean
          identifier_id: string
          identifier_manufacturer: string
          identifier_type: Database["public"]["Enums"]["part_identifier_type"]
          identifier_value: string
          image_url: string
          inventory_item_id: string
          inventory_name: string
          inventory_sku: string
          is_in_stock: boolean
          is_low_stock: boolean
          is_matching_input: boolean
          is_primary: boolean
          location: string
          low_stock_threshold: number
          quantity_on_hand: number
        }[]
      }
      get_audit_actor_info: {
        Args: never
        Returns: {
          actor_email: string
          actor_id: string
          actor_name: string
        }[]
      }
      get_audit_log_timeline: {
        Args: {
          p_action?: string
          p_actor_id?: string
          p_bucket: string
          p_date_from: string
          p_date_to: string
          p_entity_type?: string
          p_organization_id: string
          p_search?: string
        }
        Returns: {
          action: string
          bucket: string
          count: number
        }[]
      }
      get_compatible_parts_for_equipment: {
        Args: { p_equipment_ids: string[]; p_organization_id: string }
        Returns: {
          default_unit_cost: number
          external_id: string
          has_alternates: boolean
          image_url: string
          inventory_item_id: string
          location: string
          low_stock_threshold: number
          match_type: string
          name: string
          quantity_on_hand: number
          sku: string
        }[]
      }
      get_compatible_parts_for_make_model: {
        Args: {
          p_manufacturer: string
          p_model?: string
          p_organization_id: string
        }
        Returns: {
          default_unit_cost: number
          external_id: string
          image_url: string
          inventory_item_id: string
          is_in_stock: boolean
          is_verified: boolean
          location: string
          low_stock_threshold: number
          match_type: string
          name: string
          quantity_on_hand: number
          rule_match_type: Database["public"]["Enums"]["model_match_type"]
          rule_status: Database["public"]["Enums"]["verification_status"]
          sku: string
        }[]
      }
      get_current_billing_period: {
        Args: never
        Returns: {
          period_end: string
          period_start: string
        }[]
      }
      get_current_user_id: { Args: never; Returns: string }
      get_dashboard_pm_statuses: {
        Args: { p_equipment_ids: string[]; p_organization_id: string }
        Returns: {
          days_overdue: number
          equipment_id: string
          hours_overdue: number
          interval_type: string
          interval_value: number
          is_overdue: boolean
          last_pm_completed_at: string
          source: string
          template_name: string
        }[]
      }
      get_dashboard_trends: {
        Args: {
          p_days?: number
          p_org_id: string
          p_team_id?: string
          p_unassigned?: boolean
        }
        Returns: {
          needs_attention_delta: number
          needs_attention_direction: string
          needs_attention_series: number[]
          overdue_work_delta: number
          overdue_work_direction: string
          overdue_work_series: number[]
          total_equipment_delta: number
          total_equipment_direction: string
          total_equipment_series: number[]
          total_work_orders_delta: number
          total_work_orders_direction: string
          total_work_orders_series: number[]
        }[]
      }
      get_effective_pm_interval_policy_for_equipment: {
        Args: { p_equipment_id: string }
        Returns: {
          interval_type: string
          interval_value: number
          schedule_mode: string
          source: string
          template_name: string
        }[]
      }
      get_equipment_for_inventory_item_rules: {
        Args: { p_item_id: string; p_organization_id: string }
        Returns: {
          equipment_id: string
          location: string
          manufacturer: string
          matched_rule_id: string
          matched_rule_manufacturer: string
          matched_rule_match_type: Database["public"]["Enums"]["model_match_type"]
          matched_rule_model: string
          matched_rule_status: Database["public"]["Enums"]["verification_status"]
          model: string
          name: string
          serial_number: string
          status: string
        }[]
      }
      get_equipment_pm_status: {
        Args: { p_equipment_id: string }
        Returns: {
          days_overdue: number
          equipment_id: string
          hours_overdue: number
          interval_type: string
          interval_value: number
          is_overdue: boolean
          last_pm_completed_at: string
          source: string
          template_name: string
        }[]
      }
      get_export_job_status: { Args: { p_job_id: string }; Returns: Json }
      get_fleet_efficiency: {
        Args: { p_org_id: string; p_team_ids?: string[] }
        Returns: {
          active_work_orders_count: number
          equipment_count: number
          team_id: string
          team_name: string
        }[]
      }
      get_global_pm_template_names: {
        Args: never
        Returns: {
          name: string
        }[]
      }
      get_google_workspace_connection_status: {
        Args: { p_organization_id: string }
        Returns: {
          access_token_expires_at: string
          connected_at: string
          connected_email: string
          domain: string
          is_connected: boolean
          scopes: string
        }[]
      }
      get_inventory_list_metadata: {
        Args: { p_organization_id: string }
        Returns: Json
      }
      get_invitation_by_token_secure: {
        Args: { p_token: string }
        Returns: {
          email: string
          expires_at: string
          id: string
          invited_by_name: string
          message: string
          organization_id: string
          organization_name: string
          role: string
          status: string
        }[]
      }
      get_invitations_atomic: {
        Args: { org_id: string | null; user_uuid: string }
        Returns: {
          organization_id: string
          organization_name: string
          attempted_at: string | null
          delivery_status: string | null
          accepted_at: string
          created_at: string
          declined_at: string
          email: string
          expired_at: string
          expires_at: string
          id: string
          message: string
          role: string
          slot_purchase_id: string
          slot_reserved: boolean
          status: string
        }[]
      }
      get_invitations_bypass_optimized: {
        Args: { org_id: string; user_uuid: string }
        Returns: {
          accepted_at: string
          created_at: string
          declined_at: string
          email: string
          expired_at: string
          expires_at: string
          id: string
          message: string
          role: string
          slot_purchase_id: string
          slot_reserved: boolean
          status: string
        }[]
      }
      get_latest_completed_pm: {
        Args: { equipment_uuid: string }
        Returns: {
          completed_at: string
          completed_by: string
          id: string
          work_order_id: string
          work_order_title: string
        }[]
      }
      get_matching_pm_templates: {
        Args: { p_equipment_id: string; p_organization_id: string }
        Returns: {
          is_protected: boolean
          match_type: string
          matched_manufacturer: string
          matched_model: string
          template_description: string
          template_id: string
          template_name: string
          template_organization_id: string
        }[]
      }
      get_member_profiles_secure: {
        Args: { org_id: string }
        Returns: {
          created_at: string
          email: string
          email_private: boolean
          id: string
          name: string
          updated_at: string
        }[]
      }
      get_org_equipment_pm_statuses: {
        Args: { p_organization_id: string }
        Returns: {
          days_overdue: number
          equipment_id: string
          hours_overdue: number
          interval_type: string
          interval_value: number
          is_overdue: boolean
          last_pm_completed_at: string
          source: string
          template_name: string
        }[]
      }
      get_organization_deletion_stats: {
        Args: { p_organization_id: string }
        Returns: Json
      }
      get_organization_exemptions: {
        Args: { org_id: string }
        Returns: {
          exemption_type: string
          exemption_value: number
          expires_at: string
          reason: string
        }[]
      }
      get_organization_member_profile: {
        Args: { member_user_id: string }
        Returns: {
          created_at: string
          email: string
          email_private: boolean
          id: string
          name: string
          updated_at: string
        }[]
      }
      get_organization_premium_features: {
        Args: { org_id: string }
        Returns: Json
      }
      get_organization_slot_availability: {
        Args: { org_id: string }
        Returns: {
          available_slots: number
          current_period_end: string
          current_period_start: string
          total_purchased: number
          used_slots: number
        }[]
      }
      get_organization_slot_availability_with_exemptions: {
        Args: { org_id: string }
        Returns: {
          available_slots: number
          current_period_end: string
          current_period_start: string
          exempted_slots: number
          total_purchased: number
          used_slots: number
        }[]
      }
      get_organization_storage_mb: { Args: { org_id: string }; Returns: number }
      get_pending_transfer_requests: {
        Args: never
        Returns: {
          created_at: string
          expires_at: string
          from_user_id: string
          from_user_name: string
          id: string
          is_incoming: boolean
          organization_id: string
          organization_name: string
          to_user_id: string
          to_user_name: string
          transfer_reason: string
        }[]
      }
      get_pending_workspace_personal_org_merge_requests: {
        Args: never
        Returns: {
          created_at: string
          expires_at: string
          id: string
          is_incoming: boolean
          request_reason: string
          requested_by_name: string
          requested_by_user_id: string
          requested_for_name: string
          requested_for_user_id: string
          workspace_org_id: string
          workspace_org_name: string
        }[]
      }
      get_personal_org_merge_preview: {
        Args: { p_workspace_org_id: string }
        Returns: Json
      }
      get_product_onboarding_status: {
        Args: { p_organization_id: string }
        Returns: {
          completed_at: string
          equipment_count: number
          is_org_admin: boolean
          needs_onboarding: boolean
          teams_count: number
        }[]
      }
      get_quickbooks_connection_status: {
        Args: { p_organization_id: string }
        Returns: {
          company_name: string | null
          environment: string | null
          connection_id: string | null
          review_state: string | null
          can_confirm: boolean
          review_deadline: string | null
          mapping_count: number
          switching: boolean
          access_token_expires_at: string
          connected_at: string
          is_access_token_valid: boolean
          is_connected: boolean
          is_refresh_token_valid: boolean
          realm_id: string
          refresh_token_expires_at: string
          scopes: string
        }[]
      }
      get_support_access_status: {
        Args: { p_organization_id: string }
        Returns: {
          expires_at: string
          grant_id: string
          granted_at: string
          granted_by_name: string
          source: string
        }[]
      }
      get_system_user_id: { Args: never; Returns: string }
      get_user_invitations_safe: {
        Args: { org_id: string; user_uuid: string }
        Returns: {
          accepted_at: string
          created_at: string
          declined_at: string
          email: string
          expired_at: string
          expires_at: string
          id: string
          message: string
          role: string
          slot_purchase_id: string
          slot_reserved: boolean
          status: string
        }[]
      }
      get_user_managed_teams: {
        Args: { user_uuid: string }
        Returns: {
          is_only_manager: boolean
          organization_id: string
          team_id: string
          team_name: string
        }[]
      }
      get_user_org_role_direct: {
        Args: { org_id: string; user_uuid: string }
        Returns: string
      }
      get_user_org_role_secure: {
        Args: { org_id: string; user_uuid: string }
        Returns: string
      }
      get_user_organization_membership: {
        Args: { user_uuid: string }
        Returns: {
          organization_id: string
          role: string
          status: string
        }[]
      }
      get_user_organizations: {
        Args: { user_uuid: string }
        Returns: {
          organization_id: string
        }[]
      }
      get_user_quickbooks_permission: {
        Args: { p_organization_id: string }
        Returns: boolean
      }
      get_user_team_memberships: {
        Args: { org_id: string; user_uuid: string }
        Returns: {
          joined_date: string
          role: string
          team_id: string
          team_name: string
        }[]
      }
      get_user_teams_for_notifications: {
        Args: { user_uuid: string }
        Returns: {
          has_access: boolean
          organization_id: string
          organization_name: string
          team_id: string
          team_name: string
          user_role: string
        }[]
      }
      get_workspace_onboarding_state: {
        Args: { p_user_id: string }
        Returns: {
          domain: string
          domain_status: string
          email: string
          has_other_organization_membership: boolean
          has_pending_claim: boolean
          has_pending_invitation: boolean
          has_workspace_membership: boolean
          is_workspace_connected: boolean
          workspace_org_id: string
        }[]
      }
      grant_support_access: {
        Args: {
          p_duration_hours: number
          p_granted_by: string
          p_operator_ids: string[]
          p_organization_id: string
          p_source: string
          p_ticket_ref?: string
        }
        Returns: Json
      }
      grant_support_with_reason: {
        Args: {
          p_duration_hours: number
          p_granted_by: string
          p_operator_ids: string[]
          p_organization_id: string
          p_reason: string
          p_source: string
          p_ticket_ref: string
        }
        Returns: Json
      }
      handle_invitation_account_creation: {
        Args: { p_invitation_id: string; p_user_id: string }
        Returns: Json
      }
      handle_team_manager_removal: {
        Args: { org_id: string; user_uuid: string }
        Returns: Json
      }
      historical_timeline_allowed_next_statuses: {
        Args: {
          p_current_status: Database["public"]["Enums"]["work_order_status"]
        }
        Returns: Database["public"]["Enums"]["work_order_status"][]
      }
      import_shop_rows: {
        Args: { p_kind: string; p_org: string; p_rows: Json }
        Returns: Json
      }
      initiate_ownership_transfer: {
        Args: {
          p_organization_id: string
          p_to_user_id: string
          p_transfer_reason?: string
        }
        Returns: Json
      }
      inventory_number: { Args: { value: string }; Returns: string }
      receive_inventory: {
        Args: { p_org: string; p_action: string; p_params: Json }
        Returns: Json
      }
      inventory_window: {
        Args: { p_filters: Json; p_org: string; p_skip: number; p_take: number }
        Returns: Json
      }
      invoice_snapshot: {
        Args: { p_job: string; p_org: string }
        Returns: Json
      }
      invoke_queue_worker: { Args: never; Returns: undefined }
      invoke_quickbooks_invoice_status_sync: { Args: never; Returns: undefined }
      invoke_quickbooks_token_refresh: { Args: never; Returns: undefined }
      is_equipment_team_manager: {
        Args: { p_equipment_id: string; p_user_id: string }
        Returns: boolean
      }
      is_org_admin: {
        Args: { org_id: string; user_uuid: string }
        Returns: boolean
      }
      is_org_member: {
        Args: { org_id: string; user_uuid: string }
        Returns: boolean
      }
      is_org_operational_admin: {
        Args: { org_id: string; user_uuid: string }
        Returns: boolean
      }
      is_organization_admin: {
        Args: { org_id: string; user_uuid: string }
        Returns: boolean
      }
      is_organization_member: {
        Args: { org_id: string; user_uuid: string }
        Returns: boolean
      }
      is_parts_consumer: {
        Args: { p_organization_id: string; p_user_id?: string }
        Returns: boolean
      }
      is_parts_manager: {
        Args: { p_organization_id: string; p_user_id?: string }
        Returns: boolean
      }
      is_team_viewer_or_requestor: {
        Args: { p_team_id: string; p_user_id: string }
        Returns: boolean
      }
      is_user_google_oauth_verified: {
        Args: { p_user_id: string }
        Returns: boolean
      }
      is_valid_work_order_assignee: {
        Args: {
          p_assignee_id: string
          p_equipment_id: string
          p_organization_id: string
        }
        Returns: boolean
      }
      is_work_order_team_manager: {
        Args: { p_user_id: string; p_work_order_id: string }
        Returns: boolean
      }
      latest_scans_for_equipment_ids: {
        Args: { p_equipment_ids: string[]; p_organization_id: string }
        Returns: {
          equipment_id: string
          location: string
          scanned_at: string
        }[]
      }
      leave_organization: { Args: { p_organization_id: string }; Returns: Json }
      leave_organization_safely: { Args: { org_id: string }; Returns: Json }
      list_active_stripe_subscriptions: {
        Args: never
        Returns: {
          current_period_end: string
          status: string
          stripe_customer_email: string
          stripe_customer_id: string
          stripe_customer_metadata: string
          subscription_id: string
        }[]
      }
      list_operator_checkin_restorable_template_ids: {
        Args: { p_organization_id: string; p_template_ids?: string[] }
        Returns: string[]
      }
      list_pm_templates:
        | {
            Args: never
            Returns: {
              is_global: boolean
              item_count: number
              template_name: string
            }[]
          }
        | {
            Args: { org_id: string }
            Returns: {
              created_at: string
              created_by: string
              description: string
              id: string
              is_protected: boolean
              name: string
              organization_id: string
              template_data: Json
              updated_at: string
              updated_by: string
            }[]
          }
      log_audit_entry: {
        Args: {
          p_action: string
          p_changes: Json
          p_entity_id: string
          p_entity_name: string
          p_entity_type: string
          p_metadata?: Json
          p_organization_id: string
        }
        Returns: string
      }
      log_audit_export_notification: {
        Args: { p_exported_count: number; p_organization_id: string }
        Returns: undefined
      }
      log_equipment_location_change: {
        Args: {
          p_address_city?: string
          p_address_country?: string
          p_address_state?: string
          p_address_street?: string
          p_equipment_id: string
          p_formatted_address?: string
          p_latitude?: number
          p_longitude?: number
          p_metadata?: Json
          p_source: string
        }
        Returns: string
      }
      log_invitation_performance: {
        Args: {
          error_message?: string
          execution_time_ms: number
          function_name: string
          success: boolean
        }
        Returns: undefined
      }
      log_invoice_export_audit: {
        Args: {
          p_action: string
          p_actor_id?: string
          p_ip_address?: string
          p_organization_id: string
          p_quickbooks_invoice_id: string
          p_quickbooks_invoice_number: string
          p_realm_id: string
          p_work_order_id: string
        }
        Returns: string
      }
      log_work_order_service_hours: {
        Args: { p_hours: number; p_notes?: string; p_work_order_id: string }
        Returns: Json
      }
      machine_open_work: {
        Args: { p_equipment: string; p_exclude?: string; p_org: string }
        Returns: Json
      }
      manage_pm_drafts: {
        Args: {
          p_action: string
          p_equipment?: string
          p_org: string
          p_params?: Json
        }
        Returns: Json
      }
      manage_repairs: {
        Args: {
          p_action: string
          p_org: string
          p_params?: Json
          p_ticket?: string
        }
        Returns: Json
      }
      manage_service_tag: {
        Args: {
          p_action?: string
          p_approved?: boolean
          p_badge?: boolean
          p_customer_approved?: boolean
          p_due?: string
          p_equipment: string
          p_expected_due?: string
          p_inspection?: boolean
          p_org: string
          p_since?: string
        }
        Returns: Json
      }
      migrate_personal_org_to_workspace_for_user: {
        Args: { p_user_id: string; p_workspace_org_id: string }
        Returns: Json
      }
      migrate_personal_orgs_to_workspace: {
        Args: { p_domain: string; p_workspace_org_id: string }
        Returns: Json
      }
      monitoring_healthcheck: {
        Args: never
        Returns: {
          checked_at: string
          ok: boolean
        }[]
      }
      monitoring_queue_health: {
        Args: never
        Returns: {
          archived_24h: number
          oldest_visible_age_seconds: number
          queue_name: string
        }[]
      }
      normalize_compatibility_pattern: {
        Args: {
          p_match_type: Database["public"]["Enums"]["model_match_type"]
          p_pattern: string
        }
        Returns: string
      }
      normalize_domain: { Args: { p_domain: string }; Returns: string }
      normalize_email: { Args: { p_email: string }; Returns: string }
      notify_org_admins: {
        Args: {
          p_actor_id?: string
          p_data?: Json
          p_message: string
          p_organization_id: string
          p_title: string
          p_type: string
        }
        Returns: undefined
      }
      operator_add_equipment: {
        Args: {
          p_equipment: Json
          p_operator_id: string
          p_organization_id: string
        }
        Returns: number
      }
      operator_delete_equipment: {
        Args: {
          p_equipment_id: string
          p_operator_id: string
          p_organization_id: string
        }
        Returns: undefined
      }
      operator_get_organization: {
        Args: { p_organization_id: string }
        Returns: Json
      }
      operator_list_unclaimed_organizations: {
        Args: never
        Returns: {
          equipment_count: number
          id: string
          name: string
          pending_staff: number
          provisioned_at: string
          provisioned_by: string
        }[]
      }
      operator_revoke_staged_member: {
        Args: { p_operator_id: string; p_staged_member_id: string }
        Returns: undefined
      }
      operator_stage_member: {
        Args: {
          p_attach_existing?: boolean
          p_email: string
          p_operator_id: string
          p_organization_id: string
          p_role: string
          p_team_id?: string
          p_team_role?: Database["public"]["Enums"]["team_member_role"]
        }
        Returns: string
      }
      operator_verified_account_emails: {
        Args: { p_emails: string[] }
        Returns: string[]
      }
      org_is_operator_editable: {
        Args: { p_organization_id: string }
        Returns: boolean
      }
      paperwork_invoice: {
        Args: {
          p_action: string
          p_actor: string
          p_data: Json
          p_id: string
          p_org: string
        }
        Returns: Json
      }
      paperwork_monitor: {
        Args: { p_action: string; p_data?: Json }
        Returns: Json
      }
      part_activity: {
        Args: { p_after?: string; p_org: string; p_since: string }
        Returns: {
          changed: string
          item: string
          memberships: number
        }[]
      }
      peek_google_workspace_oauth_session: {
        Args: { p_nonce: string; p_session_token: string }
        Returns: {
          origin_url: string
          redirect_url: string
        }[]
      }
      prepare_account_deletion: {
        Args: {
          p_actor_id?: string
          p_dsr_request_id?: string
          p_user_id: string
        }
        Returns: Json
      }
      preserve_user_attribution: {
        Args: { user_uuid: string }
        Returns: undefined
      }
      preview_account_deletion: { Args: { p_user_id: string }; Returns: Json }
      equipment_manuals: {
        Args: { p_action: string; p_org: string; p_params?: Json }
        Returns: Json
      }
      manual_drive_worker: {
        Args: { p_action: string; p_org: string; p_params: Json }
        Returns: Json
      }
      private_drive_worker: {
        Args: { p_action: string; p_org: string; p_params: Json }
        Returns: Json
      }
      private_evidence: {
        Args: { p_action: string; p_org: string; p_params?: Json }
        Returns: Json
      }
      process_all_pending_departures: { Args: never; Returns: Json }
      process_departure_batch: {
        Args: { p_batch_size?: number; p_queue_id: string }
        Returns: Json
      }
      provision_organization: {
        Args: {
          p_attach_existing_emails?: string[]
          p_equipment: Json
          p_name: string
          p_operator_id: string
          p_request_id: string
          p_staff: Json
          p_team_name: string
        }
        Returns: Json
      }
      reconcile_google_workspace_directory: {
        Args: { p_organization_id: string; p_sync_started_at: string }
        Returns: Json
      }
      reconcile_support_operators: {
        Args: { p_operator_ids: string[] }
        Returns: number
      }
      record_historical_once: {
        Args: { p_body: Json; p_key: string; p_org: string }
        Returns: Json
      }
      record_meter_once: {
        Args: { p_body: Json; p_key: string; p_org: string }
        Returns: Json
      }
      record_part_use_once: {
        Args: { p_org: string; p_params: Json }
        Returns: Json
      }
      record_work_order_charge: {
        Args: {
          p_cost_id: string
          p_description: string
          p_item_id?: string
          p_organization_id: string
          p_quantity: number
          p_unit_price_cents: number
          p_work_order_id: string
        }
        Returns: string
      }
      record_work_order_milestone: {
        Args: {
          p_milestone: string
          p_organization_id: string
          p_scheduled_for?: string
          p_work_order_id: string
        }
        Returns: boolean
      }
      record_work_order_office_review: {
        Args: {
          p_action: string
          p_note?: string
          p_organization_id: string
          p_review_key: string
          p_work_order_id: string
        }
        Returns: boolean
      }
      record_work_order_payment_follow_up: {
        Args: {
          p_action: string
          p_next_check_at?: string
          p_note?: string
          p_organization_id: string
          p_payment_key: string
          p_work_order_id: string
        }
        Returns: boolean
      }
      reflect_invoice: {
        Args: {
          p_data: Json
          p_invoice: string
          p_order: string
          p_org: string
          p_realm: string
        }
        Returns: number
      }
      refresh_quickbooks_tokens_manual: {
        Args: never
        Returns: {
          credentials_count: number
          message: string
        }[]
      }
      refresh_stripe_materialized_views: { Args: never; Returns: undefined }
      release_quickbooks_claim: {
        Args: {
          p_claim: string
          p_org: string
          p_realm: string
          p_reconnect: boolean
        }
        Returns: undefined
      }
      release_reserved_slot: {
        Args: { invitation_id: string; org_id: string }
        Returns: undefined
      }
      remove_organization_member: {
        Args: {
          p_organization_id: string
          p_reason?: string
          p_user_id: string
        }
        Returns: Json
      }
      remove_organization_member_safely: {
        Args: { org_id: string; removed_by: string; user_uuid: string }
        Returns: Json
      }
      replace_historical_work_order_timeline: {
        Args: {
          p_events: Json
          p_organization_id: string
          p_skip_audit?: boolean
          p_work_order_id: string
        }
        Returns: Json
      }
      request_equipment_access: {
        Args: { p_role: string; p_tag: string }
        Returns: undefined
      }
      request_workspace_personal_org_merge: {
        Args: {
          p_reason?: string
          p_target_user_id: string
          p_workspace_org_id: string
        }
        Returns: Json
      }
      reserve_import_chunk: {
        Args: {
          p_actor: string
          p_bytes: number
          p_cells: number
          p_import: string
          p_index: number
          p_org: string
          p_rows: number
          p_team: string
        }
        Returns: boolean
      }
      reserve_slot_for_invitation: {
        Args: { invitation_id: string; org_id: string }
        Returns: boolean
      }
      resolve_effective_pm_interval_policy: {
        Args: { p_equipment_id: string }
        Returns: {
          interval_type: string
          interval_value: number
          source: string
          template_name: string
        }[]
      }
      resolve_operator_checkin_by_token: {
        Args: { p_token_hash: string }
        Returns: Json
      }
      resolve_quick_form_by_token: {
        Args: { p_token_hash: string }
        Returns: Json
      }
      resolve_service_tag: {
        Args: { p_history?: boolean; p_suffix?: string; p_tag: string }
        Returns: Json
      }
      respond_to_ownership_transfer: {
        Args: {
          p_accept: boolean
          p_departing_owner_role?: string
          p_response_reason?: string
          p_transfer_id: string
        }
        Returns: Json
      }
      respond_to_workspace_personal_org_merge: {
        Args: {
          p_accept: boolean
          p_request_id: string
          p_response_reason?: string
        }
        Returns: Json
      }
      restore_operator_checklist_template: {
        Args: { p_template_id: string }
        Returns: number
      }
      revert_pm_completion: {
        Args: { p_pm_id: string; p_reason?: string }
        Returns: Json
      }
      revert_work_order_status: {
        Args: { p_reason?: string; p_work_order_id: string }
        Returns: Json
      }
      review_equipment_access: {
        Args: {
          p_action?: string
          p_equipment?: string
          p_org: string
          p_request?: string
          p_team?: string
        }
        Returns: Json
      }
      review_estimate: {
        Args: {
          p_consent?: boolean
          p_decision?: string
          p_signer?: string
          p_token: string
        }
        Returns: Json
      }
      revoke_provisioned_member: {
        Args: { p_staged_member_id: string }
        Returns: undefined
      }
      revoke_support_access: {
        Args: { p_organization_id: string }
        Returns: boolean
      }
      rotate_operator_checkin_token: {
        Args: { p_settings_id: string }
        Returns: {
          raw_token: string
          token_hash: string
        }[]
      }
      rotate_quick_form_token: {
        Args: { p_quick_form_id: string }
        Returns: {
          raw_token: string
          token_hash: string
        }[]
      }
      save_inventory_grid_row: {
        Args: {
          p_changes: Json
          p_item_id: string
          p_organization_id: string
          p_request_id: string
          p_version: string
        }
        Returns: number
      }
      save_quickbooks_pair: {
        Args: {
          p_access: string
          p_access_until: string
          p_claim: string
          p_org: string
          p_realm: string
          p_refresh: string
          p_refresh_until: string
          p_scopes: string
        }
        Returns: boolean
      }
      search_shop: { Args: { p_org: string; p_query: string }; Returns: Json }
      select_google_workspace_members: {
        Args: {
          p_admin_emails?: string[]
          p_emails: string[]
          p_organization_id: string
        }
        Returns: Json
      }
      service_file: {
        Args: { p_equipment: string; p_org: string; p_ticket?: string }
        Returns: Json
      }
      set_bypass_triggers: { Args: { bypass?: boolean }; Returns: undefined }
      set_rls_context: { Args: { context_name: string }; Returns: undefined }
      set_work_order_creation_image: {
        Args: {
          p_image: string
          p_order: string
          p_org: string
          p_version: string
        }
        Returns: string
      }
      set_work_order_follow_up: {
        Args: {
          p_follow_up_key: string
          p_next_check_at?: string
          p_organization_id: string
          p_work_order_id: string
        }
        Returns: boolean
      }
      should_notify_user_for_work_order: {
        Args: {
          organization_uuid: string
          user_uuid: string
          work_order_status: string
          work_order_team_id: string
        }
        Returns: boolean
      }
      snapshot_account_deletion_attribution: {
        Args: { p_user_id: string }
        Returns: undefined
      }
      stage_provisioned_member: {
        Args: {
          p_email: string
          p_organization_id: string
          p_role: string
          p_team_id?: string
          p_team_role?: Database["public"]["Enums"]["team_member_role"]
        }
        Returns: string
      }
      storage_object_path_segment_uuid: {
        Args: { p_object_name: string; p_segment_index: number }
        Returns: string
      }
      submit_operator_checkin_public: {
        Args: {
          p_answered_required_count: number
          p_checklist_answers: Json
          p_client_field_values: Json
          p_equipment_field_values: Json
          p_is_complete: boolean
          p_operator_field_values: Json
          p_request_fingerprint?: string
          p_required_item_count: number
          p_template_snapshot: Json
          p_token_hash: string
        }
        Returns: Json
      }
      submit_privacy_intake: {
        Args: {
          p_details: string
          p_email: string
          p_name: string
          p_organization_id: string
          p_type: string
          p_user_id: string
        }
        Returns: Json
      }
      submit_quick_form_public: {
        Args: {
          p_client_context: Json
          p_field_values: Json
          p_form_snapshot: Json
          p_request_fingerprint?: string
          p_token_hash: string
        }
        Returns: Json
      }
      support_grant_is_live: { Args: { p_grant_id: string }; Returns: boolean }
      synthesize_historical_timeline_events: {
        Args: {
          p_assignee_id?: string
          p_completed_date: string
          p_historical_start_date: string
          p_status: Database["public"]["Enums"]["work_order_status"]
        }
        Returns: Json
      }
      trigger_departure_processing: { Args: never; Returns: Json }
      update_equipment_note: {
        Args: {
          p_content?: string
          p_equipment_id: string
          p_is_private?: boolean
          p_note_id: string
          p_organization_id: string
        }
        Returns: Json
      }
      update_equipment_working_hours: {
        Args: {
          p_equipment_id: string
          p_new_hours: number
          p_notes?: string
          p_update_source?: string
          p_work_order_id?: string
        }
        Returns: Json
      }
      update_historical_work_order_note_timestamp: {
        Args: {
          p_created_at: string
          p_note_id: string
          p_organization_id: string
          p_work_order_id: string
        }
        Returns: Json
      }
      update_manual_external_customer_contact: {
        Args: {
          p_contact_id: string
          p_email: string
          p_name: string
          p_notes: string
          p_organization_id: string
          p_phone: string
          p_role: string
        }
        Returns: {
          created_at: string | null
          customer_id: string
          email: string | null
          id: string
          last_synced_at: string | null
          name: string
          notes: string | null
          phone: string | null
          role: string | null
          source: string
          source_external_id: string | null
          source_field: string | null
          source_payload: Json | null
          updated_at: string | null
        }
        SetofOptions: {
          from: "*"
          to: "external_customer_contacts"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      update_member_quickbooks_permission: {
        Args: {
          p_can_manage_quickbooks: boolean
          p_organization_id: string
          p_target_user_id: string
        }
        Returns: {
          message: string
          success: boolean
        }[]
      }
      update_organization_billing_metrics: {
        Args: { org_id: string }
        Returns: undefined
      }
      update_work_order_note: {
        Args: {
          p_content?: string
          p_is_private?: boolean
          p_note_id: string
          p_organization_id: string
          p_work_order_id: string
        }
        Returns: Json
      }
      user_has_access: { Args: { user_uuid: string }; Returns: boolean }
      user_is_org_admin: {
        Args: { check_user_id?: string; org_id: string }
        Returns: boolean
      }
      user_is_org_member: {
        Args: { check_user_id?: string; org_id: string }
        Returns: boolean
      }
      validate_google_workspace_oauth_session: {
        Args: { p_session_token: string }
        Returns: {
          is_valid: boolean
          nonce: string
          organization_id: string
          origin_url: string
          redirect_url: string
          user_id: string
        }[]
      }
      validate_invitation_for_account_creation: {
        Args: { p_invitation_id: string }
        Returns: Json
      }
    }
    Enums: {
      equipment_kind:
        | "off_road"
        | "motor_vehicle"
        | "trailer"
        | "attachment"
        | "other"
      equipment_ownership: "customer" | "shop"
      equipment_status: "active" | "maintenance" | "inactive"
      equipment_use:
        | "resale_inventory"
        | "rental_fleet"
        | "rental_and_resale"
        | "shop_use"
      inventory_transaction_type:
        | "usage"
        | "restock"
        | "adjustment"
        | "initial"
        | "work_order"
      model_match_type: "any" | "exact" | "prefix" | "wildcard"
      organization_plan: "free" | "premium"
      part_identifier_type:
        | "oem"
        | "aftermarket"
        | "sku"
        | "mpn"
        | "upc"
        | "cross_ref"
      team_member_role:
        | "owner"
        | "manager"
        | "technician"
        | "requestor"
        | "viewer"
      verification_status: "unverified" | "verified" | "deprecated"
      work_order_priority: "low" | "medium" | "high"
      work_order_status:
        | "submitted"
        | "accepted"
        | "assigned"
        | "in_progress"
        | "on_hold"
        | "completed"
        | "cancelled"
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
  graphql_public: {
    Enums: {},
  },
  pgmq_public: {
    Enums: {},
  },
  public: {
    Enums: {
      equipment_kind: [
        "off_road",
        "motor_vehicle",
        "trailer",
        "attachment",
        "other",
      ],
      equipment_ownership: ["customer", "shop"],
      equipment_status: ["active", "maintenance", "inactive"],
      equipment_use: [
        "resale_inventory",
        "rental_fleet",
        "rental_and_resale",
        "shop_use",
      ],
      inventory_transaction_type: [
        "usage",
        "restock",
        "adjustment",
        "initial",
        "work_order",
      ],
      model_match_type: ["any", "exact", "prefix", "wildcard"],
      organization_plan: ["free", "premium"],
      part_identifier_type: [
        "oem",
        "aftermarket",
        "sku",
        "mpn",
        "upc",
        "cross_ref",
      ],
      team_member_role: [
        "owner",
        "manager",
        "technician",
        "requestor",
        "viewer",
      ],
      verification_status: ["unverified", "verified", "deprecated"],
      work_order_priority: ["low", "medium", "high"],
      work_order_status: [
        "submitted",
        "accepted",
        "assigned",
        "in_progress",
        "on_hold",
        "completed",
        "cancelled",
      ],
    },
  },
} as const

