#pragma once
#include "definitions.hpp"
#include <array>
#include <random>

class solver
{
  public:
    static bool is_solvable(state test);

    static state generate_random(int fill_cells);

    static AC3_result solve_sudoko(state initial);

  private:
    constexpr static std::array<int, DOMAIN_SIZE> domain = {1, 2, 3, 4, 5, 6, 7, 8, 9};

    static AC3_result solve_ac3(state initial, std::array<std::array<std::vector<int>, COLS>, ROWS> domains,
                                cell guessed_cell);

    constexpr static int revise(std::array<std::array<std::vector<int>, COLS>, ROWS> &domains, cell xi, cell xj);

    constexpr static std::array<cell, 20> get_neighbors(int r, int c);

    constexpr static int count_zeros(const state &test)
    {
        int count{};
        for (int r = 0; r < ROWS; ++r)
        {
            for (int c = 0; c < COLS; ++c)
            {
                count += !test.board[r][c];
            }
        }

        return count;
    }

    static bool backtrack_ac3(state &current, AC3_result &full_result,
                              std::array<std::array<std::vector<int>, COLS>, ROWS> current_domains = {},
                              cell guessed_cell = {-1, -1});

    constexpr static bool backtrack_solvable(state &test, std::array<std::array<bool, DOMAIN_SIZE + 1>, ROWS> &row_used,
                                             std::array<std::array<bool, DOMAIN_SIZE + 1>, COLS> &col_used,
                                             std::array<std::array<bool, DOMAIN_SIZE + 1>, 9> &box_used,
                                             int empty_cells);

    template <std::uniform_random_bit_generator RNG> constexpr static bool backtrack_solve(state &test, RNG &gen);
};

#include "ac3_solve.hpp"
#include "generate_random.hpp"
#include "solvability_check.hpp"
