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
    PostgrestVersion: "17.1"
  }
  public: {
    Tables: {
      business_transactions: {
        Row: {
          bill_type: string
          created_at: string
          customer_name: string | null
          discount: number
          due_date: string | null
          id: string
          invoice_number: string
          notes: string | null
          paid_amount: number
          party_id: string | null
          shop_id: string
          status: string
          subtotal: number
          tax: number
          total_amount: number
          transaction_date: string
          transaction_time: string
          transaction_type: string
        }
        ComputedFields: never
        Insert: {
          bill_type?: string
          created_at?: string
          customer_name?: string | null
          discount?: number
          due_date?: string | null
          id?: string
          invoice_number: string
          notes?: string | null
          paid_amount?: number
          party_id?: string | null
          shop_id: string
          status?: string
          subtotal?: number
          tax?: number
          total_amount?: number
          transaction_date?: string
          transaction_time?: string
          transaction_type: string
        }
        Update: {
          bill_type?: string
          created_at?: string
          customer_name?: string | null
          discount?: number
          due_date?: string | null
          id?: string
          invoice_number?: string
          notes?: string | null
          paid_amount?: number
          party_id?: string | null
          shop_id?: string
          status?: string
          subtotal?: number
          tax?: number
          total_amount?: number
          transaction_date?: string
          transaction_time?: string
          transaction_type?: string
        }
        Relationships: [
          {
            foreignKeyName: "business_transactions_party_shop_fkey"
            columns: ["party_id", "shop_id"]
            isOneToOne: false
            referencedRelation: "parties"
            referencedColumns: ["id", "shop_id"]
          },
          {
            foreignKeyName: "business_transactions_shop_id_fkey"
            columns: ["shop_id"]
            isOneToOne: false
            referencedRelation: "shops"
            referencedColumns: ["id"]
          },
        ]
      }
      cash_book_adjustments: {
        Row: {
          amount: number
          created_at: string
          created_by: string | null
          description: string
          entry_date: string
          entry_direction: string
          entry_time: string
          id: string
          payment_method: string
          shop_id: string
        }
        ComputedFields: never
        Insert: {
          amount: number
          created_at?: string
          created_by?: string | null
          description: string
          entry_date?: string
          entry_direction: string
          entry_time?: string
          id?: string
          payment_method?: string
          shop_id: string
        }
        Update: {
          amount?: number
          created_at?: string
          created_by?: string | null
          description?: string
          entry_date?: string
          entry_direction?: string
          entry_time?: string
          id?: string
          payment_method?: string
          shop_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "cash_book_adjustments_shop_id_fkey"
            columns: ["shop_id"]
            isOneToOne: false
            referencedRelation: "shops"
            referencedColumns: ["id"]
          },
        ]
      }
      expense_categories: {
        Row: {
          created_at: string
          id: string
          name: string
          shop_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          id?: string
          name: string
          shop_id: string
        }
        Update: {
          created_at?: string
          id?: string
          name?: string
          shop_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "expense_categories_shop_id_fkey"
            columns: ["shop_id"]
            isOneToOne: false
            referencedRelation: "shops"
            referencedColumns: ["id"]
          },
        ]
      }
      expenses: {
        Row: {
          amount: number
          category_id: string
          created_at: string
          created_by: string | null
          description: string | null
          expense_date: string
          expense_time: string
          id: string
          payment_method: string
          reference_number: string | null
          shop_id: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          amount: number
          category_id: string
          created_at?: string
          created_by?: string | null
          description?: string | null
          expense_date?: string
          expense_time?: string
          id?: string
          payment_method?: string
          reference_number?: string | null
          shop_id: string
          updated_at?: string
        }
        Update: {
          amount?: number
          category_id?: string
          created_at?: string
          created_by?: string | null
          description?: string | null
          expense_date?: string
          expense_time?: string
          id?: string
          payment_method?: string
          reference_number?: string | null
          shop_id?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "expenses_category_shop_fkey"
            columns: ["category_id", "shop_id"]
            isOneToOne: false
            referencedRelation: "expense_categories"
            referencedColumns: ["id", "shop_id"]
          },
          {
            foreignKeyName: "expenses_shop_id_fkey"
            columns: ["shop_id"]
            isOneToOne: false
            referencedRelation: "shops"
            referencedColumns: ["id"]
          },
        ]
      }
      invoice_number_counters: {
        Row: {
          last_number: number
          shop_id: string
          transaction_type: string
        }
        ComputedFields: never
        Insert: {
          last_number?: number
          shop_id: string
          transaction_type: string
        }
        Update: {
          last_number?: number
          shop_id?: string
          transaction_type?: string
        }
        Relationships: [
          {
            foreignKeyName: "invoice_number_counters_shop_id_fkey"
            columns: ["shop_id"]
            isOneToOne: false
            referencedRelation: "shops"
            referencedColumns: ["id"]
          },
        ]
      }
      parties: {
        Row: {
          address: string | null
          created_at: string | null
          id: string
          name: string
          notes: string | null
          opening_balance: number | null
          party_type: string
          phone: string | null
          shop_id: string
          updated_at: string
          whatsapp_number: string | null
        }
        ComputedFields: never
        Insert: {
          address?: string | null
          created_at?: string | null
          id?: string
          name: string
          notes?: string | null
          opening_balance?: number | null
          party_type?: string
          phone?: string | null
          shop_id: string
          updated_at?: string
          whatsapp_number?: string | null
        }
        Update: {
          address?: string | null
          created_at?: string | null
          id?: string
          name?: string
          notes?: string | null
          opening_balance?: number | null
          party_type?: string
          phone?: string | null
          shop_id?: string
          updated_at?: string
          whatsapp_number?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "parties_shop_id_fkey"
            columns: ["shop_id"]
            isOneToOne: false
            referencedRelation: "shops"
            referencedColumns: ["id"]
          },
        ]
      }
      party_ledger_entries: {
        Row: {
          created_at: string
          credit: number
          debit: number
          description: string | null
          entry_date: string
          entry_time: string
          entry_type: string
          id: string
          party_id: string
          payment_id: string | null
          reversal_of_id: string | null
          reversed_by_id: string | null
          shop_id: string
          transaction_id: string | null
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          credit?: number
          debit?: number
          description?: string | null
          entry_date?: string
          entry_time?: string
          entry_type: string
          id?: string
          party_id: string
          payment_id?: string | null
          reversal_of_id?: string | null
          reversed_by_id?: string | null
          shop_id: string
          transaction_id?: string | null
        }
        Update: {
          created_at?: string
          credit?: number
          debit?: number
          description?: string | null
          entry_date?: string
          entry_time?: string
          entry_type?: string
          id?: string
          party_id?: string
          payment_id?: string | null
          reversal_of_id?: string | null
          reversed_by_id?: string | null
          shop_id?: string
          transaction_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "ledger_party_shop_fkey"
            columns: ["party_id", "shop_id"]
            isOneToOne: false
            referencedRelation: "parties"
            referencedColumns: ["id", "shop_id"]
          },
          {
            foreignKeyName: "ledger_payment_shop_fkey"
            columns: ["payment_id", "shop_id"]
            isOneToOne: false
            referencedRelation: "payments"
            referencedColumns: ["id", "shop_id"]
          },
          {
            foreignKeyName: "ledger_reversal_fkey"
            columns: ["reversal_of_id"]
            isOneToOne: false
            referencedRelation: "party_ledger_entries"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "ledger_reversed_by_fkey"
            columns: ["reversed_by_id"]
            isOneToOne: false
            referencedRelation: "party_ledger_entries"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "ledger_transaction_shop_fkey"
            columns: ["transaction_id", "shop_id"]
            isOneToOne: false
            referencedRelation: "business_transactions"
            referencedColumns: ["id", "shop_id"]
          },
          {
            foreignKeyName: "party_ledger_entries_shop_id_fkey"
            columns: ["shop_id"]
            isOneToOne: false
            referencedRelation: "shops"
            referencedColumns: ["id"]
          },
        ]
      }
      payments: {
        Row: {
          amount: number
          created_at: string
          id: string
          notes: string | null
          party_id: string
          payment_date: string
          payment_method: string
          payment_time: string
          payment_type: string
          reference_number: string | null
          shop_id: string
          status: string
          transaction_id: string | null
          void_reason: string | null
          voided_at: string | null
        }
        ComputedFields: never
        Insert: {
          amount: number
          created_at?: string
          id?: string
          notes?: string | null
          party_id: string
          payment_date?: string
          payment_method: string
          payment_time?: string
          payment_type: string
          reference_number?: string | null
          shop_id: string
          status?: string
          transaction_id?: string | null
          void_reason?: string | null
          voided_at?: string | null
        }
        Update: {
          amount?: number
          created_at?: string
          id?: string
          notes?: string | null
          party_id?: string
          payment_date?: string
          payment_method?: string
          payment_time?: string
          payment_type?: string
          reference_number?: string | null
          shop_id?: string
          status?: string
          transaction_id?: string | null
          void_reason?: string | null
          voided_at?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "payments_party_shop_fkey"
            columns: ["party_id", "shop_id"]
            isOneToOne: false
            referencedRelation: "parties"
            referencedColumns: ["id", "shop_id"]
          },
          {
            foreignKeyName: "payments_shop_id_fkey"
            columns: ["shop_id"]
            isOneToOne: false
            referencedRelation: "shops"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "payments_transaction_shop_fkey"
            columns: ["transaction_id", "shop_id"]
            isOneToOne: false
            referencedRelation: "business_transactions"
            referencedColumns: ["id", "shop_id"]
          },
        ]
      }
      product_categories: {
        Row: {
          created_at: string
          description: string | null
          id: string
          name: string
          shop_id: string
          sort_order: number
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          description?: string | null
          id?: string
          name: string
          shop_id: string
          sort_order?: number
        }
        Update: {
          created_at?: string
          description?: string | null
          id?: string
          name?: string
          shop_id?: string
          sort_order?: number
        }
        Relationships: [
          {
            foreignKeyName: "product_categories_shop_id_fkey"
            columns: ["shop_id"]
            isOneToOne: false
            referencedRelation: "shops"
            referencedColumns: ["id"]
          },
        ]
      }
      product_unit_conversions: {
        Row: {
          created_at: string | null
          id: string
          product_id: string
          quantity_in_base: number
          shop_id: string
          unit_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string | null
          id?: string
          product_id: string
          quantity_in_base: number
          shop_id: string
          unit_id: string
        }
        Update: {
          created_at?: string | null
          id?: string
          product_id?: string
          quantity_in_base?: number
          shop_id?: string
          unit_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "conversion_product_shop_fkey"
            columns: ["product_id", "shop_id"]
            isOneToOne: false
            referencedRelation: "products"
            referencedColumns: ["id", "shop_id"]
          },
          {
            foreignKeyName: "conversion_product_shop_fkey"
            columns: ["product_id", "shop_id"]
            isOneToOne: false
            referencedRelation: "v_product_stock"
            referencedColumns: ["id", "shop_id"]
          },
          {
            foreignKeyName: "conversion_unit_shop_fkey"
            columns: ["unit_id", "shop_id"]
            isOneToOne: false
            referencedRelation: "units"
            referencedColumns: ["id", "shop_id"]
          },
          {
            foreignKeyName: "product_unit_conversions_shop_id_fkey"
            columns: ["shop_id"]
            isOneToOne: false
            referencedRelation: "shops"
            referencedColumns: ["id"]
          },
        ]
      }
      product_unit_settings: {
        Row: {
          conversion_quantity: number
          created_at: string | null
          id: string
          product_id: string
          shop_id: string
          transaction_type: string
          unit_id: string
        }
        ComputedFields: never
        Insert: {
          conversion_quantity: number
          created_at?: string | null
          id?: string
          product_id: string
          shop_id: string
          transaction_type: string
          unit_id: string
        }
        Update: {
          conversion_quantity?: number
          created_at?: string | null
          id?: string
          product_id?: string
          shop_id?: string
          transaction_type?: string
          unit_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "product_unit_settings_shop_id_fkey"
            columns: ["shop_id"]
            isOneToOne: false
            referencedRelation: "shops"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "settings_product_shop_fkey"
            columns: ["product_id", "shop_id"]
            isOneToOne: false
            referencedRelation: "products"
            referencedColumns: ["id", "shop_id"]
          },
          {
            foreignKeyName: "settings_product_shop_fkey"
            columns: ["product_id", "shop_id"]
            isOneToOne: false
            referencedRelation: "v_product_stock"
            referencedColumns: ["id", "shop_id"]
          },
          {
            foreignKeyName: "settings_unit_shop_fkey"
            columns: ["unit_id", "shop_id"]
            isOneToOne: false
            referencedRelation: "units"
            referencedColumns: ["id", "shop_id"]
          },
        ]
      }
      products: {
        Row: {
          allow_decimal: boolean | null
          base_unit_id: string | null
          base_unit_name: string | null
          brand: string | null
          category_id: string | null
          created_at: string | null
          demand_qty: number
          description: string | null
          id: string
          is_active: boolean
          minimum_stock: number | null
          name: string
          opening_stock: number | null
          packaging_size: string | null
          purchase_price: number | null
          sale_price: number | null
          shop_id: string
          sku: string | null
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          allow_decimal?: boolean | null
          base_unit_id?: string | null
          base_unit_name?: string | null
          brand?: string | null
          category_id?: string | null
          created_at?: string | null
          demand_qty?: number
          description?: string | null
          id?: string
          is_active?: boolean
          minimum_stock?: number | null
          name: string
          opening_stock?: number | null
          packaging_size?: string | null
          purchase_price?: number | null
          sale_price?: number | null
          shop_id: string
          sku?: string | null
          updated_at?: string
        }
        Update: {
          allow_decimal?: boolean | null
          base_unit_id?: string | null
          base_unit_name?: string | null
          brand?: string | null
          category_id?: string | null
          created_at?: string | null
          demand_qty?: number
          description?: string | null
          id?: string
          is_active?: boolean
          minimum_stock?: number | null
          name?: string
          opening_stock?: number | null
          packaging_size?: string | null
          purchase_price?: number | null
          sale_price?: number | null
          shop_id?: string
          sku?: string | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "products_base_unit_id_shop_id_fkey"
            columns: ["base_unit_id", "shop_id"]
            isOneToOne: false
            referencedRelation: "units"
            referencedColumns: ["id", "shop_id"]
          },
          {
            foreignKeyName: "products_category_shop_fkey"
            columns: ["category_id", "shop_id"]
            isOneToOne: false
            referencedRelation: "product_categories"
            referencedColumns: ["id", "shop_id"]
          },
          {
            foreignKeyName: "products_shop_id_fkey"
            columns: ["shop_id"]
            isOneToOne: false
            referencedRelation: "shops"
            referencedColumns: ["id"]
          },
        ]
      }
      rate_list_bp_secrets: {
        Row: {
          bp_manual_code: string | null
          bp_mode: string
          rate_list_item_id: string
          shop_id: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          bp_manual_code?: string | null
          bp_mode?: string
          rate_list_item_id: string
          shop_id: string
          updated_at?: string
        }
        Update: {
          bp_manual_code?: string | null
          bp_mode?: string
          rate_list_item_id?: string
          shop_id?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "rate_list_bp_secrets_rate_list_item_id_fkey"
            columns: ["rate_list_item_id"]
            isOneToOne: true
            referencedRelation: "rate_list_items"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "rate_list_bp_secrets_shop_id_fkey"
            columns: ["shop_id"]
            isOneToOne: false
            referencedRelation: "shops"
            referencedColumns: ["id"]
          },
        ]
      }
      rate_list_categories: {
        Row: {
          code: string | null
          created_at: string
          id: string
          name: string
          shop_id: string
          sort_order: number
          sub_sizes: string[]
        }
        ComputedFields: never
        Insert: {
          code?: string | null
          created_at?: string
          id?: string
          name: string
          shop_id: string
          sort_order?: number
          sub_sizes?: string[]
        }
        Update: {
          code?: string | null
          created_at?: string
          id?: string
          name?: string
          shop_id?: string
          sort_order?: number
          sub_sizes?: string[]
        }
        Relationships: [
          {
            foreignKeyName: "rate_list_categories_shop_id_fkey"
            columns: ["shop_id"]
            isOneToOne: false
            referencedRelation: "shops"
            referencedColumns: ["id"]
          },
        ]
      }
      rate_list_items: {
        Row: {
          category_id: string
          created_at: string
          effective_date: string
          id: string
          is_active: boolean
          item_name: string
          new_rate: number
          old_rate: number
          product_id: string | null
          rate_unit: string
          shop_id: string
          sort_order: number
          sub_size: string | null
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          category_id: string
          created_at?: string
          effective_date?: string
          id?: string
          is_active?: boolean
          item_name: string
          new_rate?: number
          old_rate?: number
          product_id?: string | null
          rate_unit: string
          shop_id: string
          sort_order?: number
          sub_size?: string | null
          updated_at?: string
        }
        Update: {
          category_id?: string
          created_at?: string
          effective_date?: string
          id?: string
          is_active?: boolean
          item_name?: string
          new_rate?: number
          old_rate?: number
          product_id?: string | null
          rate_unit?: string
          shop_id?: string
          sort_order?: number
          sub_size?: string | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "rate_list_items_cat_shop_fkey"
            columns: ["category_id", "shop_id"]
            isOneToOne: false
            referencedRelation: "rate_list_categories"
            referencedColumns: ["id", "shop_id"]
          },
          {
            foreignKeyName: "rate_list_items_product_shop_fkey"
            columns: ["product_id", "shop_id"]
            isOneToOne: false
            referencedRelation: "products"
            referencedColumns: ["id", "shop_id"]
          },
          {
            foreignKeyName: "rate_list_items_product_shop_fkey"
            columns: ["product_id", "shop_id"]
            isOneToOne: false
            referencedRelation: "v_product_stock"
            referencedColumns: ["id", "shop_id"]
          },
          {
            foreignKeyName: "rate_list_items_shop_id_fkey"
            columns: ["shop_id"]
            isOneToOne: false
            referencedRelation: "shops"
            referencedColumns: ["id"]
          },
        ]
      }
      rate_list_price_history: {
        Row: {
          changed_by: string | null
          created_at: string
          id: string
          new_rate: number
          old_rate: number
          rate_date: string
          rate_list_item_id: string
          shop_id: string
        }
        ComputedFields: never
        Insert: {
          changed_by?: string | null
          created_at?: string
          id?: string
          new_rate: number
          old_rate: number
          rate_date: string
          rate_list_item_id: string
          shop_id: string
        }
        Update: {
          changed_by?: string | null
          created_at?: string
          id?: string
          new_rate?: number
          old_rate?: number
          rate_date?: string
          rate_list_item_id?: string
          shop_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "rate_list_price_history_rate_list_item_id_fkey"
            columns: ["rate_list_item_id"]
            isOneToOne: false
            referencedRelation: "rate_list_items"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "rate_list_price_history_shop_id_fkey"
            columns: ["shop_id"]
            isOneToOne: false
            referencedRelation: "shops"
            referencedColumns: ["id"]
          },
        ]
      }
      record_edit_history: {
        Row: {
          changed_at: string
          changed_by: string | null
          id: string
          new_values: NonNullable<Json>
          old_values: NonNullable<Json>
          record_id: string
          shop_id: string
          table_name: string
        }
        ComputedFields: never
        Insert: {
          changed_at?: string
          changed_by?: string | null
          id?: string
          new_values: NonNullable<Json>
          old_values: NonNullable<Json>
          record_id: string
          shop_id: string
          table_name: string
        }
        Update: {
          changed_at?: string
          changed_by?: string | null
          id?: string
          new_values?: NonNullable<Json>
          old_values?: NonNullable<Json>
          record_id?: string
          shop_id?: string
          table_name?: string
        }
        Relationships: [
          {
            foreignKeyName: "record_edit_history_shop_id_fkey"
            columns: ["shop_id"]
            isOneToOne: false
            referencedRelation: "shops"
            referencedColumns: ["id"]
          },
        ]
      }
      shop_members: {
        Row: {
          created_at: string
          full_name: string | null
          id: string
          is_active: boolean
          role: string
          shop_id: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          full_name?: string | null
          id?: string
          is_active?: boolean
          role: string
          shop_id: string
          user_id: string
        }
        Update: {
          created_at?: string
          full_name?: string | null
          id?: string
          is_active?: boolean
          role?: string
          shop_id?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "shop_members_shop_id_fkey"
            columns: ["shop_id"]
            isOneToOne: false
            referencedRelation: "shops"
            referencedColumns: ["id"]
          },
        ]
      }
      shops: {
        Row: {
          address: string | null
          created_at: string | null
          email: string | null
          id: string
          logo_path: string | null
          name: string
          owner_id: string
          phone: string | null
          phone_secondary: string | null
          tagline: string | null
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          address?: string | null
          created_at?: string | null
          email?: string | null
          id?: string
          logo_path?: string | null
          name?: string
          owner_id: string
          phone?: string | null
          phone_secondary?: string | null
          tagline?: string | null
          updated_at?: string
        }
        Update: {
          address?: string | null
          created_at?: string | null
          email?: string | null
          id?: string
          logo_path?: string | null
          name?: string
          owner_id?: string
          phone?: string | null
          phone_secondary?: string | null
          tagline?: string | null
          updated_at?: string
        }
        Relationships: []
      }
      stock_movements: {
        Row: {
          created_at: string
          id: string
          movement_date: string
          movement_type: string
          notes: string | null
          product_id: string
          quantity_change: number
          reversal_of_id: string | null
          shop_id: string
          transaction_id: string | null
          transaction_item_id: string | null
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          id?: string
          movement_date?: string
          movement_type: string
          notes?: string | null
          product_id: string
          quantity_change: number
          reversal_of_id?: string | null
          shop_id: string
          transaction_id?: string | null
          transaction_item_id?: string | null
        }
        Update: {
          created_at?: string
          id?: string
          movement_date?: string
          movement_type?: string
          notes?: string | null
          product_id?: string
          quantity_change?: number
          reversal_of_id?: string | null
          shop_id?: string
          transaction_id?: string | null
          transaction_item_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "stock_movements_reversal_of_id_fkey"
            columns: ["reversal_of_id"]
            isOneToOne: false
            referencedRelation: "stock_movements"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "stock_movements_shop_id_fkey"
            columns: ["shop_id"]
            isOneToOne: false
            referencedRelation: "shops"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "stock_movements_transaction_item_id_fkey"
            columns: ["transaction_item_id"]
            isOneToOne: false
            referencedRelation: "transaction_items"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "stock_product_shop_fkey"
            columns: ["product_id", "shop_id"]
            isOneToOne: false
            referencedRelation: "products"
            referencedColumns: ["id", "shop_id"]
          },
          {
            foreignKeyName: "stock_product_shop_fkey"
            columns: ["product_id", "shop_id"]
            isOneToOne: false
            referencedRelation: "v_product_stock"
            referencedColumns: ["id", "shop_id"]
          },
          {
            foreignKeyName: "stock_transaction_shop_fkey"
            columns: ["transaction_id", "shop_id"]
            isOneToOne: false
            referencedRelation: "business_transactions"
            referencedColumns: ["id", "shop_id"]
          },
        ]
      }
      transaction_attachments: {
        Row: {
          attachment_type: string
          created_at: string
          expense_id: string | null
          file_name: string
          file_path: string
          file_size: number | null
          id: string
          mime_type: string | null
          payment_id: string | null
          shop_id: string
          transaction_id: string | null
          uploaded_by: string | null
        }
        ComputedFields: never
        Insert: {
          attachment_type: string
          created_at?: string
          expense_id?: string | null
          file_name: string
          file_path: string
          file_size?: number | null
          id?: string
          mime_type?: string | null
          payment_id?: string | null
          shop_id: string
          transaction_id?: string | null
          uploaded_by?: string | null
        }
        Update: {
          attachment_type?: string
          created_at?: string
          expense_id?: string | null
          file_name?: string
          file_path?: string
          file_size?: number | null
          id?: string
          mime_type?: string | null
          payment_id?: string | null
          shop_id?: string
          transaction_id?: string | null
          uploaded_by?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "attachment_expense_fkey"
            columns: ["expense_id"]
            isOneToOne: false
            referencedRelation: "expenses"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "attachment_payment_shop_fkey"
            columns: ["payment_id", "shop_id"]
            isOneToOne: false
            referencedRelation: "payments"
            referencedColumns: ["id", "shop_id"]
          },
          {
            foreignKeyName: "attachment_transaction_shop_fkey"
            columns: ["transaction_id", "shop_id"]
            isOneToOne: false
            referencedRelation: "business_transactions"
            referencedColumns: ["id", "shop_id"]
          },
          {
            foreignKeyName: "transaction_attachments_shop_id_fkey"
            columns: ["shop_id"]
            isOneToOne: false
            referencedRelation: "shops"
            referencedColumns: ["id"]
          },
        ]
      }
      transaction_items: {
        Row: {
          cost_price: number
          created_at: string
          id: string
          line_discount: number
          line_total: number
          product_id: string
          quantity: number
          transaction_id: string
          unit_id: string
          unit_price: number
        }
        ComputedFields: never
        Insert: {
          cost_price?: number
          created_at?: string
          id?: string
          line_discount?: number
          line_total?: number
          product_id: string
          quantity: number
          transaction_id: string
          unit_id: string
          unit_price?: number
        }
        Update: {
          cost_price?: number
          created_at?: string
          id?: string
          line_discount?: number
          line_total?: number
          product_id?: string
          quantity?: number
          transaction_id?: string
          unit_id?: string
          unit_price?: number
        }
        Relationships: [
          {
            foreignKeyName: "transaction_items_product_id_fkey"
            columns: ["product_id"]
            isOneToOne: false
            referencedRelation: "products"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "transaction_items_product_id_fkey"
            columns: ["product_id"]
            isOneToOne: false
            referencedRelation: "v_product_stock"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "transaction_items_transaction_id_fkey"
            columns: ["transaction_id"]
            isOneToOne: false
            referencedRelation: "business_transactions"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "transaction_items_unit_id_fkey"
            columns: ["unit_id"]
            isOneToOne: false
            referencedRelation: "units"
            referencedColumns: ["id"]
          },
        ]
      }
      units: {
        Row: {
          base_factor: number | null
          created_at: string | null
          id: string
          name: string
          shop_id: string
          short_name: string | null
          unit_category: string | null
        }
        ComputedFields: never
        Insert: {
          base_factor?: number | null
          created_at?: string | null
          id?: string
          name: string
          shop_id: string
          short_name?: string | null
          unit_category?: string | null
        }
        Update: {
          base_factor?: number | null
          created_at?: string | null
          id?: string
          name?: string
          shop_id?: string
          short_name?: string | null
          unit_category?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "units_shop_id_fkey"
            columns: ["shop_id"]
            isOneToOne: false
            referencedRelation: "shops"
            referencedColumns: ["id"]
          },
        ]
      }
    }
    Views: {
      v_cash_book_entries: {
        Row: {
          cash_in: number | null
          cash_out: number | null
          created_at: string | null
          description: string | null
          entry_date: string | null
          entry_time: string | null
          payment_method: string | null
          reference_number: string | null
          shop_id: string | null
          source_id: string | null
          source_type: string | null
        }
        ComputedFields: never
        Relationships: []
      }
      v_product_stock: {
        Row: {
          allow_decimal: boolean | null
          base_factor: number | null
          base_unit_id: string | null
          base_unit_name: string | null
          base_unit_short_name: string | null
          brand: string | null
          category_id: string | null
          category_name: string | null
          created_at: string | null
          current_stock: number | null
          description: string | null
          id: string | null
          is_active: boolean | null
          is_low_stock: boolean | null
          is_out_of_stock: boolean | null
          minimum_stock: number | null
          name: string | null
          opening_stock: number | null
          packaging_size: string | null
          purchase_price: number | null
          sale_price: number | null
          shop_id: string | null
          sku: string | null
          unit_category: string | null
          updated_at: string | null
        }
        ComputedFields: never
        Relationships: [
          {
            foreignKeyName: "products_base_unit_id_shop_id_fkey"
            columns: ["base_unit_id", "shop_id"]
            isOneToOne: false
            referencedRelation: "units"
            referencedColumns: ["id", "shop_id"]
          },
          {
            foreignKeyName: "products_category_shop_fkey"
            columns: ["category_id", "shop_id"]
            isOneToOne: false
            referencedRelation: "product_categories"
            referencedColumns: ["id", "shop_id"]
          },
          {
            foreignKeyName: "products_shop_id_fkey"
            columns: ["shop_id"]
            isOneToOne: false
            referencedRelation: "shops"
            referencedColumns: ["id"]
          },
        ]
      }
    }
    Functions: {
      encode_bp_code: { Args: { p_rate: number }; Returns: string }
      get_my_shop_membership: {
        Args: Record<PropertyKey, never>
        Returns: {
          full_name: string
          role: string
          shop_id: string
          shop_name: string
        }[]
      }
      get_owner_rate_list_bp: {
        Args: { p_shop_id: string }
        Returns: {
          bp_code: string
          bp_mode: string
          rate_list_item_id: string
        }[]
      }
      sync_transaction_stock: {
        Args: { p_transaction_id: string }
        Returns: undefined
      }
    }
    Enums: {
      [_ in never]: never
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
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
        DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])
    : never) = never,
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
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never) = never,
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
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never) = never,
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
  EnumName extends (DefaultSchemaEnumNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"]
    : never) = never,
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
  CompositeTypeName extends (PublicCompositeTypeNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"]
    : never) = never,
> = PublicCompositeTypeNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"][CompositeTypeName]
  : PublicCompositeTypeNameOrOptions extends keyof DefaultSchema["CompositeTypes"]
    ? DefaultSchema["CompositeTypes"][PublicCompositeTypeNameOrOptions]
    : never

export const Constants = {
  public: {
    Enums: {},
  },
} as const
