#pragma once
#include "solver.hpp"

inline bool solver::is_solvable(state test)
{
    if (!test.is_valid())
        return false;

    std::array<std::array<bool, DOMAIN_SIZE + 1>, ROWS> row_used{};
    std::array<std::array<bool, DOMAIN_SIZE + 1>, COLS> col_used{};
    std::array<std::array<bool, DOMAIN_SIZE + 1>, 9> box_used{};
    int empty_cells = 0;

    for (int r = 0; r < ROWS; ++r)
    {
        for (int c = 0; c < COLS; ++c)
        {
            int val = test.board[r][c];
            if (val == 0)
            {
                ++empty_cells;
            }
            else
            {
                int b = (r / 3) * 3 + (c / 3);
                row_used[r][val] = true;
                col_used[c][val] = true;
                box_used[b][val] = true;
            }
        }
    }

    return backtrack_solvable(test, row_used, col_used, box_used, empty_cells);
}

/*
 * this function is supposed to return true
 * if the given configuration is solvable by doing backtracking
 * and finidng a solution to the configuration after the state it's self
 * is validated as a valid start
 * so let's begin
 */
constexpr bool solver::backtrack_solvable(state &test, std::array<std::array<bool, DOMAIN_SIZE + 1>, ROWS> &row_used,
                                          std::array<std::array<bool, DOMAIN_SIZE + 1>, COLS> &col_used,
                                          std::array<std::array<bool, DOMAIN_SIZE + 1>, 9> &box_used, int empty_cells)
{
    // all complete
    if (empty_cells == 0)
        return true;

    int best_r = -1, best_c = -1;
    int min_candidates = DOMAIN_SIZE + 1;

    // MRV to check solvability quickly
    for (int r = 0; r < ROWS; ++r)
    {
        for (int c = 0; c < COLS; ++c)
        {
            if (test.board[r][c] == 0)
            {
                int b = (r / 3) * 3 + (c / 3);
                int count = 0;

                for (auto &element : domain)
                {
                    if (!row_used[r][element] and !col_used[c][element] and !box_used[b][element])
                        ++count;
                }

                if (count == 0)
                    return false;

                if (count < min_candidates)
                {
                    min_candidates = count;
                    best_r = r;
                    best_c = c;
                }
            }
        }
    }

    int best_b = (best_r / 3) * 3 + (best_c / 3);

    for (auto &element : domain)
    {
        // don't search if the element can't be used
        if (row_used[best_r][element] or col_used[best_c][element] or box_used[best_b][element])
            continue;

        test.board[best_r][best_c] = element;
        row_used[best_r][element] = true;
        col_used[best_c][element] = true;
        box_used[best_b][element] = true;

        if (backtrack_solvable(test, row_used, col_used, box_used, empty_cells - 1))
            return true;

        test.board[best_r][best_c] = 0;
        row_used[best_r][element] = false;
        col_used[best_c][element] = false;
        box_used[best_b][element] = false;
    }

    return false;
}
