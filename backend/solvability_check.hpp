#pragma once
#include "solver.hpp"

inline bool solver::is_solvable(state test)
{
    return test.is_valid() and backtrack_solvable(test);
}

/*
 * this function is supposed to return true
 * if the given configuration is solvable by doing backtracking
 * and finidng a solution to the configuration after the state it's self
 * is validated as a valid start
 * so let's begin
 */
constexpr bool solver::backtrack_solvable(state &test)
{
    // all complete
    if (count_zeros(test) == 0)
        return true;

    for (int r = 0; r < ROWS; ++r)
    {
        for (int c = 0; c < COLS; ++c)
        {
            // empty cell we can start playing with it
            if (test.board[r][c] == 0)
            {
                for (auto &element : domain)
                {
                    test.board[r][c] = element;

                    if (test.is_valid() and backtrack_solvable(test))
                        return true;

                    test.board[r][c] = 0;
                }
                return false;
            }
        }
    }
    return false;
}
